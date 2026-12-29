import { isBookableDay, isCancellable, isKeyCollectable, isValidRange } from '../shared/rules.js';
import { campusNow, isValidDay, shiftDay } from '../shared/time.js';
import { approveStudent, inviteStaff, register } from './accounts.js';
import { identify } from './auth/identity.js';
import { cancelBooking, insertBooking, queries } from './bookings.js';
import { isIntraConfigured } from './config.js';
import { sendStaffNotice } from './discord/staff-notice.js';
import { fail, isSameOrigin, json, readJsonObject } from './http.js';

// `access` is the least a caller needs:
//   signed-in  any identity, even without a profile
//   member     passes the 42 Intra requirement when Intra is configured
//   approved   a member whose account is approved
//   staff      approved Bocal staff
const ROUTES = {
  'GET /api/session': { access: 'signed-in', handler: getSession },
  'GET /api/calendar': { access: 'member', handler: getCalendar },
  'GET /api/mine': { access: 'member', handler: getOwnBookings },
  'GET /api/staff': { access: 'staff', handler: getRecords },
  'POST /api/register': { access: 'signed-in', handler: register },
  'POST /api/book': { access: 'approved', handler: book },
  'POST /api/cancel': { access: 'approved', handler: cancel },
  'POST /api/collect': { access: 'staff', handler: collectKey },
  'POST /api/approve': { access: 'staff', handler: approveStudent },
  'POST /api/invite': { access: 'staff', handler: inviteStaff }
};

export async function handleApi(req, env, url) {
  try {
    const user = await identify(req, env);
    if (!user) return fail('Sign in to continue.', 401);
    if (req.method !== 'GET' && req.method !== 'POST') return fail('Method not allowed', 405);

    const route = ROUTES[`${req.method} ${url.pathname}`];
    if (!route) return fail('Not found', 404);

    let body = null;
    if (req.method === 'POST') {
      if (!isSameOrigin(req, url)) return fail('Invalid request origin.', 403);
      if (!req.headers.get('content-type')?.includes('application/json')) return fail('JSON required.');
      body = await readJsonObject(req);
      if (!body) return fail('Invalid JSON.');
    }

    const db = queries(env);
    const me = await findProfile(db, user.uid);
    const context = {
      ...user, ...db, env, url, body, me,
      isStaff: me?.role === 'staff' && me.approved === 1,
      now: campusNow(),
      timestamp: new Date().toISOString()
    };
    return checkAccess(route.access, context) || await route.handler(context);
  } catch (error) {
    console.error('Room request failed', error.message);
    return fail('Something went wrong. Please try again.', 500);
  }
}

async function findProfile({ first }, uid) {
  const profile = await first('SELECT * FROM profiles WHERE uid = ?', uid);
  return profile && { ...profile, login: profile.intra_login ?? profile.login };
}

/** An error response when the caller may not use the route, otherwise null. */
function checkAccess(access, { env, me, isStaff, provider }) {
  if (access === 'signed-in') return null;
  if (access === 'staff') return isStaff ? null : fail('Staff access required.', 403);
  if (access === 'approved' && !me?.approved) {
    return fail('Staff must approve your account first.', 403);
  }
  if (isIntraConfigured(env) && provider === 'chatgpt' && !isStaff) {
    return fail('Students must sign in through 42 Intra.', 403);
  }
  return null;
}

function getSession({ me, email, provider, now }) {
  return json({ me, email, provider, today: now.day, minute: now.minute });
}

/** Other students' bookings expose times only: no identity, booking ID or key record. */
async function getCalendar({ url, uid, all }) {
  const from = url.searchParams.get('from');
  if (!isValidDay(from)) return fail('Invalid week');
  const rows = await all(
    `SELECT day, start, end, CASE WHEN uid = ? THEN id ELSE NULL END AS own_id
     FROM reservations
     WHERE day BETWEEN ? AND ? AND cancelled_at IS NULL
     ORDER BY day, start`,
    uid, from, shiftDay(from, 6)
  );
  return json({ rows });
}

async function getOwnBookings({ uid, all }) {
  const rows = await all(
    `SELECT id, uid, day, start, end, created_at, notified_at, collected_at, cancelled_at, cancelled_by
     FROM reservations WHERE uid = ? ORDER BY day DESC, start DESC`,
    uid
  );
  return json({ rows });
}

async function getRecords({ all }) {
  const rows = await all(
    `SELECT r.id, r.uid, r.day, r.start, r.end, r.created_at, r.notified_at,
       r.collected_at, r.collected_by, r.cancelled_at, r.cancelled_by, p.email,
       COALESCE(p.intra_login, p.login) || CASE
         WHEN p.uid LIKE 'discord:%' OR p.uid LIKE 'demo:discord:%' THEN ' (Discord, unverified)'
         ELSE '' END AS login,
       COALESCE(c.intra_login, c.login) AS collector_login,
       COALESCE(x.intra_login, x.login) AS canceller_login
     FROM reservations r
     JOIN profiles p ON p.uid = r.uid
     LEFT JOIN profiles c ON c.uid = r.collected_by
     LEFT JOIN profiles x ON x.uid = r.cancelled_by
     ORDER BY r.day DESC, r.start DESC`
  );
  return json({ rows });
}

async function book({ env, body, me, uid, provider, run, now, timestamp }) {
  if (me.role !== 'student') return fail('Sign in as a student to book.', 403);
  if (isIntraConfigured(env) && provider !== '42') {
    return fail('Sign in with 42 Intra to reserve the room.', 403);
  }
  const { day, start, end } = body;
  if (!isValidRange(day, start, end)) return fail('Choose a valid 15-minute time range.');
  if (!isBookableDay(day, now)) return fail('Book at least one calendar day before the interview.');
  if (body.agree !== true) return fail('Accept the room rules before booking.');

  const id = crypto.randomUUID();
  if (!await insertBooking(run, { id, uid, day, start, end, createdAt: timestamp })) {
    return fail('This range is no longer available. Please select another time.', 409);
  }
  await sendStaffNotice(env, { day, start, end });
  return json({ ok: true, id });
}

async function cancel({ body, uid, isStaff, first, run, now, timestamp }) {
  const reservation = await first('SELECT * FROM reservations WHERE id = ?', String(body.id || ''));
  if (!reservation || (reservation.uid !== uid && !isStaff)) return fail('Reservation not found.', 404);
  if (reservation.cancelled_at) return fail('Reservation is cancelled.');
  if (!isCancellable(reservation, now)) {
    return fail('Only unstarted reservations without a collected key may be cancelled.');
  }
  const cancelled = await cancelBooking(run, {
    id: reservation.id, cancelledBy: uid, cancelledAt: timestamp
  });
  return cancelled ? json({ ok: true }) : fail('This reservation has just changed. Refresh and try again.', 409);
}

async function collectKey({ body, uid, first, run, now, timestamp }) {
  const reservation = await first('SELECT * FROM reservations WHERE id = ?', String(body.id || ''));
  if (!reservation || reservation.cancelled_at) return fail('Reservation not found.', 404);
  if (!isKeyCollectable(reservation, now)) {
    return fail('Record collection on the interview day, from 30 minutes before the start until the end.');
  }
  const result = await run(
    `UPDATE reservations SET collected_at = ?, collected_by = ?
     WHERE id = ? AND collected_at IS NULL AND cancelled_at IS NULL`,
    timestamp, uid, reservation.id
  );
  return result.meta.changes ? json({ ok: true }) : fail('Collection was already recorded.', 409);
}
