import { openDatabase } from '../scripts/lib/database.mjs';
import { campusInstant } from '../scripts/lib/demo-data.mjs';
import worker from '../worker/index.js';
import { resetRateLimits } from '../worker/rate-limit.js';

export const ORIGIN = 'https://rooms.test';
export const YESTERDAY = '2026-06-14';
export const TODAY = '2026-06-15';
export const TOMORROW = '2026-06-16';
export const NOON = 12 * 60;
/** `created_at` of a booking made in good time for TODAY. */
export const BOOKED_EARLIER = '2026-06-10T09:00:00.000Z';

export const OWNER_EMAIL = 'owner@example.invalid';
export const DEMO_ENV = { DEMO_MODE: '1', INITIAL_STAFF_EMAIL: OWNER_EMAIL };

/** Headers that the hosting platform adds for a signed-in visitor. */
export const platformHeaders = (id, email = `${id}@example.invalid`) => ({
  'oai-authenticated-user-id': id,
  'oai-authenticated-user-email': email
});

export const OWNER = platformHeaders('owner', OWNER_EMAIL);

/** Sets the clock, so that no test depends on when it runs. */
export function setCampusTime(t, day, minute) {
  const instant = campusInstant(day, minute);
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['Date'], now: instant });
}

/** The Worker with an empty in-memory database, at noon campus time on TODAY. */
export function createSite(t, settings = {}) {
  setCampusTime(t, TODAY, NOON);
  const { sqlite, DB } = openDatabase(':memory:');
  t.after(() => sqlite.close());
  resetRateLimits();
  const env = { DB, TRUST_PLATFORM_SIGN_IN: '1', ...settings };
  const send = (path, init) => worker.fetch(new Request(ORIGIN + path, init), env);
  return {
    env,
    sqlite,
    send,
    get: (path, headers = {}) => send(path, { headers }),
    post: (path, headers, body) => send(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body)
    })
  };
}

/** A demo site with both test accounts signed in. */
export async function createDemoSite(t) {
  const site = createSite(t, DEMO_ENV);
  return {
    ...site,
    student: await signInToDemo(site, 'student'),
    staff: await signInToDemo(site, 'staff')
  };
}

/** Headers of a signed-in demo account. */
export async function signInToDemo(site, role) {
  const response = await site.post('/api/demo-login', OWNER, { role });
  return { ...OWNER, cookie: cookiePair(response, '__Host-reservation42'), 'x-room-portal': role };
}

/** 'name=value' of a cookie that the response sets. */
export const cookiePair = (response, name) => response.headers.getSetCookie()
  .find(cookie => cookie.startsWith(`${name}=`))
  ?.split(';')[0];

export function addProfile({ sqlite }, { uid, login = uid, role = 'student', approved = 1 }) {
  sqlite.prepare(
    `INSERT INTO profiles(uid, login, role, approved, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(uid, login, role, approved, new Date().toISOString());
}

/** Stores a reservation directly, for states that the API cannot create. */
export function addReservation({ sqlite, env }, fields) {
  const createdAt = new Date().toISOString();
  const row = { created_at: createdAt, ...fields };
  const names = Object.keys(row);
  sqlite.prepare(
    `INSERT INTO ${env.DEMO_MODE === '1' ? 'demo_reservations' : 'reservations'}(${names.join(', ')})
     VALUES (${names.map(() => '?').join(', ')})`
  ).run(...Object.values(row));
}

export const countRows = ({ sqlite }, table) =>
  sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
