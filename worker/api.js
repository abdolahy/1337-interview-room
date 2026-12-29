import { isBookableDay, isCancellable, isKeyCollectable, isKeyMissed, isValidRange, releaseNoShows, settings } from '../shared/rules.js';
import { campusNow, isValidDay, shiftDay } from '../shared/time.js';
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
  'POST /api/book': { access: 'approved', handler: book },
  'POST /api/cancel': { access: 'approved', handler: cancel },
  'POST /api/collect': { access: 'staff', handler: collectKey },
  'POST /api/attendance': { access: 'staff', handler: correctAttendance }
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
  const profile = await first('SELECT uid, login, intra_login, role, approved FROM profiles WHERE uid = ?', uid);
  return profile && { ...profile, login: profile.intra_login ?? profile.login };
}

/** An error response when the caller may not use the route, otherwise null. */
function checkAccess(access, { env, me, isStaff, provider }) {
  if (access === 'signed-in') return null;
  if (access === 'staff') return isStaff ? null : fail('Staff access required.', 403);
  if (access === 'approved' && !me?.approved) {
    return fail('Staff must approve your account first.', 403);
  }
  if (isIntraConfigured(env) && provider === 'platform' && !isStaff) {
    return fail('Students must sign in through 42 Intra.', 403);
  }
  return null;
}

function getSession({ me, provider, now }) {
  return json({ me, provider, today: now.day, minute: now.minute });
}

/** Other students' bookings expose times only: no identity, booking ID or key record. */
async function getCalendar({ url, uid, all, now }) {
  const from = url.searchParams.get('from');
  if (!isValidDay(from)) return fail('Invalid week');
  const reservations = await all(
    `SELECT id, uid, day, start, end, collected_at, cancelled_at, attendance
     FROM reservations
     WHERE day BETWEEN ? AND ? AND cancelled_at IS NULL
     ORDER BY day, start`,
    from, shiftDay(from, 6)
  );
  const { rows, open } = releaseNoShows(reservations, now);
  return json({
    rows: rows.map(({ id, uid: owner, day, start, end }) => ({
      day, start, end, own_id: owner === uid ? id : null
    })),
    open
  });
}

async function getOwnBookings({ uid, all }) {
  const rows = await all(
    `SELECT id, uid, day, start, end, created_at, notified_at, collected_at,
       cancelled_at, cancelled_by, attendance
     FROM reservations WHERE uid = ? ORDER BY day DESC, start DESC`,
    uid
  );
  return json({ rows });
}

async function getRecords({ all }) {
  const rows = await all(
    `SELECT r.id, r.uid, r.day, r.start, r.end, r.created_at, r.notified_at,
       r.collected_at, r.collected_by, r.cancelled_at, r.cancelled_by,
       r.attendance, r.attendance_at, r.attendance_by,
       COALESCE(p.intra_login, p.login) || CASE
         WHEN p.uid LIKE 'discord:%' OR p.uid LIKE 'demo:discord:%' THEN ' (Discord, unverified)'
         ELSE '' END AS login,
       COALESCE(c.intra_login, c.login) AS collector_login,
       COALESCE(x.intra_login, x.login) AS canceller_login,
       COALESCE(a.intra_login, a.login) AS corrector_login
     FROM reservations r
     JOIN profiles p ON p.uid = r.uid
     LEFT JOIN profiles c ON c.uid = r.collected_by
     LEFT JOIN profiles x ON x.uid = r.cancelled_by
     LEFT JOIN profiles a ON a.uid = r.attendance_by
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
  // While attendance is tracked, today is bookable inside time released by a no-show,
  // which insertBooking checks.
  const isReleasable = settings.trackAttendance && day === now.day;
  if (!isBookableDay(day, now) && !isReleasable) {
    return fail('Book at least one calendar day before the interview.');
  }
  if (body.agree !== true) return fail('Accept the room rules before booking.');

  const id = crypto.randomUUID();
  if (!await insertBooking(run, { id, uid, day, start, end, createdAt: timestamp }, now)) {
    if (isReleasable) return fail('Same-day booking is only possible in time released by a no-show.');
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
    return fail('A reservation can only be cancelled before it starts.');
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
    `UPDATE reservations SET collected_at = ?, collected_by = ?,
       attendance = NULL, attendance_by = NULL, attendance_at = NULL
     WHERE id = ? AND collected_at IS NULL AND cancelled_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM reservations later
         WHERE later.id <> ? AND later.day = ? AND later.start < ? AND later.end > ?
           AND later.cancelled_at IS NULL AND later.created_at > ?
       )`,
    timestamp, uid, reservation.id,
    reservation.id, reservation.day, reservation.end, reservation.start, reservation.created_at
  );
  return result.meta.changes
    ? json({ ok: true })
    : fail('The key was already collected, or the released time was booked by someone else.', 409);
}

/** Staff correct a no-show as 'attended' or 'excused'; null restores the no-show. */
async function correctAttendance({ body, uid, first, run, now, timestamp }) {
  const attendance = body.attendance ?? null;
  if (![null, 'attended', 'excused'].includes(attendance)) return fail('Choose attended or excused.');
  const reservation = await first('SELECT * FROM reservations WHERE id = ?', String(body.id || ''));
  if (!reservation || reservation.cancelled_at) return fail('Reservation not found.', 404);
  if (!isKeyMissed(reservation, now)) return fail('Only a missed key collection can be corrected.');
  const result = await run(
    `UPDATE reservations SET attendance = ?, attendance_by = ?, attendance_at = ?
     WHERE id = ? AND collected_at IS NULL AND cancelled_at IS NULL`,
    attendance, attendance && uid, attendance && timestamp, reservation.id
  );
  return result.meta.changes ? json({ ok: true }) : fail('This reservation has just changed. Refresh and try again.', 409);
}
