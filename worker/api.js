import { bookableDayError, isCancellable, isValidRange } from '../shared/rules.js';
import { campusNow, isValidDay, shiftDay } from '../shared/time.js';
import { identify } from './auth/identity.js';
import { cancelBooking, insertBooking, LIMIT_MESSAGE, queries } from './bookings.js';
import { isIntraConfigured } from './config.js';
import { CODE_MINUTES, createCode } from './discord/accounts.js';
import { hasDataKey } from './discord/config.js';
import { sendStaffNotice } from './discord/staff-notice.js';
import { fail, isSameOrigin, json, readJsonObject, tooManyRequests } from './http.js';
import { isRateLimited } from './rate-limit.js';

const MAX_REQUESTS_PER_MINUTE = 300;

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
  'POST /api/discord-code': { access: 'approved', handler: getDiscordCode }
};

export async function handleApi(req, env, url) {
  const user = await identify(req, env);
  if (!user) return fail('Sign in to continue.', 401);
  if (isRateLimited(`api:${user.uid}`, MAX_REQUESTS_PER_MINUTE)) return tooManyRequests();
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
  return checkAccess(route.access, context) || route.handler(context);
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

/** Other students' bookings expose times only: no identity or booking ID. */
async function getCalendar({ url, uid, all }) {
  const from = url.searchParams.get('from');
  if (!isValidDay(from)) return fail('Invalid week');
  const rows = await all(
    `SELECT day, start, end, CASE WHEN uid = ? THEN id END AS own_id
     FROM reservations
     WHERE day BETWEEN ? AND ? AND cancelled_at IS NULL
     ORDER BY day, start`,
    uid, from, shiftDay(from, 6)
  );
  return json({ rows });
}

async function getOwnBookings({ uid, all }) {
  const rows = await all(
    `SELECT id, day, start, end, created_at, cancelled_at
     FROM reservations WHERE uid = ? ORDER BY day DESC, start DESC`,
    uid
  );
  return json({ rows });
}

async function getRecords({ all }) {
  const rows = await all(
    `SELECT r.id, r.day, r.start, r.end, r.created_at, r.cancelled_at,
       COALESCE(p.intra_login, p.login) || CASE
         WHEN p.uid LIKE 'demo:discord:%' THEN ' (Discord, unverified)'
         ELSE '' END AS login
     FROM reservations r
     JOIN profiles p ON p.uid = r.uid
     ORDER BY r.day DESC, r.start DESC`
  );
  return json({ rows });
}

async function book({ env, body, me, uid, provider, first, run, now, timestamp }) {
  if (me.role !== 'student') return fail('Sign in as a student to book.', 403);
  if (isIntraConfigured(env) && provider !== '42') {
    return fail('Sign in with 42 Intra to reserve the room.', 403);
  }
  const { day, start, end } = body;
  if (!isValidRange(day, start, end)) return fail('Choose a valid 15-minute time range.');
  const dayError = bookableDayError(day, now);
  if (dayError) return fail(dayError);
  if (body.agree !== true) return fail('Accept the room rules before booking.');

  const id = crypto.randomUUID();
  const problem = await insertBooking({ first, run }, { id, uid, day, start, end, createdAt: timestamp });
  if (problem === 'limit') return fail(LIMIT_MESSAGE, 429);
  if (problem) return fail('This range is no longer available. Please select another time.', 409);
  await sendStaffNotice(env, { day, start, end });
  return json({ ok: true, id });
}

/** Only for a student signed in with 42: the code lets a Discord account book as them. */
async function getDiscordCode({ env, me, uid, provider }) {
  if (provider !== '42' || me.role !== 'student') return fail('Sign in with 42 Intra as a student first.', 403);
  if (!hasDataKey(env)) return fail('Discord booking is not available.', 404);
  return json({ code: await createCode(env, uid), minutes: CODE_MINUTES });
}

async function cancel({ body, uid, isStaff, first, run, now, timestamp }) {
  if (typeof body.id !== 'string') return fail('Reservation not found.', 404);
  const reservation = await first('SELECT id, uid, day, start, cancelled_at FROM reservations WHERE id = ?', body.id);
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
