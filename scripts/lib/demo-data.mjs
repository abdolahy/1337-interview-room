// Fictional bookings, so that a reviewer sees a calendar in use.

import { campusNow, shiftDay } from '../../shared/time.js';
import { cancelBooking, insertBooking, queries } from '../../worker/bookings.js';
import { isDemo } from '../../worker/config.js';

const MINUTE_MS = 60 * 1000;

const STAFF = 'demo:staff';
const TEST_STUDENT = 'demo:student';
const STUDENT = 'demo:sample';
const CANDIDATE = 'demo:sample-candidate';
const VISITOR = 'demo:sample-visitor';

const PROFILES = [
  { uid: STAFF, login: 'teststaff', role: 'staff' },
  { uid: TEST_STUDENT, login: 'teststudent', role: 'student' },
  { uid: STUDENT, login: 'sample_student', role: 'student' },
  { uid: CANDIDATE, login: 'sample_candidate', role: 'student' },
  { uid: VISITOR, login: 'sample_visitor', role: 'student' }
];

// `daysFromNow` counts from the day the sample is added.
const SAMPLES = [
  { uid: TEST_STUDENT, daysFromNow: -5, start: 13 * 60, end: 13 * 60 + 30 },
  { uid: CANDIDATE, daysFromNow: -4, start: 11 * 60, end: 12 * 60 },
  { uid: VISITOR, daysFromNow: -4, start: 15 * 60, end: 15 * 60 + 45 },
  { uid: STUDENT, daysFromNow: -3, start: 10 * 60, end: 10 * 60 + 45 },
  { uid: CANDIDATE, daysFromNow: -2, start: 14 * 60, end: 15 * 60 },
  { uid: STUDENT, daysFromNow: -1, start: 9 * 60 + 30, end: 10 * 60, isCancelled: true },
  { uid: VISITOR, daysFromNow: -1, start: 16 * 60, end: 16 * 60 + 30 },
  { uid: CANDIDATE, daysFromNow: 0, start: 14 * 60, end: 14 * 60 + 45 },
  { uid: STUDENT, daysFromNow: 1, start: 10 * 60, end: 10 * 60 + 45 },
  { uid: CANDIDATE, daysFromNow: 1, start: 15 * 60, end: 16 * 60 },
  { uid: VISITOR, daysFromNow: 3, start: 11 * 60, end: 11 * 60 + 30 }
];

// The hosted test site gets more, so that staff can try the search, records and export.
const FIRST_DAY = -21;
const LAST_DAY = 11;
const TEST_SITE_LOGINS = [
  'sample_atlas', 'sample_cedar', 'sample_jasmine', 'sample_olive', 'sample_saffron', 'sample_argan', 'sample_mint'
];
const TEST_SITE_PROFILES = TEST_SITE_LOGINS.map(login => ({ uid: `demo:${login}`, login, role: 'student' }));
/** [start, minutes] of the bookings on one day. The days take turns. */
const DAY_PLANS = [
  [[9 * 60 + 30, 45], [11 * 60, 60], [15 * 60, 30]],
  [[10 * 60, 60], [14 * 60, 45]],
  [[9 * 60, 30], [13 * 60 + 30, 60], [16 * 60, 45]],
  [[11 * 60 + 30, 30], [15 * 60 + 15, 60]]
];
const CANCEL_EVERY = 6;

/** The moment when campus clocks show this day and minute. */
export function campusInstant(day, minute) {
  const asUtc = time => Date.parse(`${time.day}T00:00:00Z`) + time.minute * MINUTE_MS;
  const wanted = asUtc({ day, minute });
  const campusOffset = asUtc(campusNow(new Date(wanted))) - wanted;
  return new Date(wanted - campusOffset);
}

/**
 * Fills a new database, once: samples that were cleared do not come back at the next
 * start. A sample never overlaps another booking.
 */
export async function seedDemoData(env, date = new Date()) {
  if (!isDemo(env)) throw new Error('Sample data is only for demo mode.');
  const db = queries(env);
  if (await db.first('SELECT uid FROM profiles WHERE uid = ?', STAFF)) return;
  await addProfiles(db, date);
  await addSamples(db, SAMPLES, date);
}

/**
 * Adds sample bookings to the hosted test site, once. It may already be in use, so a
 * sample is left out where a tester has a booking.
 */
export async function fillTestSite(env, date = new Date()) {
  if (!isDemo(env)) throw new Error('Sample data is only for demo mode.');
  const db = queries(env);
  if (await db.first('SELECT uid FROM profiles WHERE uid = ?', TEST_SITE_PROFILES[0].uid)) return;
  const testStudent = PROFILES.find(({ uid }) => uid === TEST_STUDENT);
  await addProfiles(db, date, [testStudent, ...TEST_SITE_PROFILES]);
  await addSamples(db, planTestSite(campusNow(date).day), date);
}

/** Two or three bookings on each weekday, by the sample logins and the test student. */
function planTestSite(today) {
  const uids = [...TEST_SITE_PROFILES.map(({ uid }) => uid), TEST_STUDENT];
  const samples = [];
  let days = 0;
  for (let daysFromNow = FIRST_DAY; daysFromNow <= LAST_DAY; daysFromNow++) {
    const weekday = new Date(`${shiftDay(today, daysFromNow)}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (const [start, minutes] of DAY_PLANS[days++ % DAY_PLANS.length]) {
      const count = samples.length + 1;
      samples.push({
        uid: uids[count % uids.length], daysFromNow, start, end: start + minutes, isCancelled: count % CANCEL_EVERY === 0
      });
    }
  }
  return samples;
}

async function addProfiles({ run }, date, profiles = PROFILES) {
  for (const { uid, login, role } of profiles) {
    await run(
      `INSERT OR IGNORE INTO profiles(uid, login, intra_login, role, approved, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
      uid, uid, login, role, date.toISOString()
    );
  }
}

/** Each sample was booked two days ahead and, if cancelled, cancelled one day ahead, but never in the future. */
async function addSamples(db, samples, date) {
  const today = campusNow(date).day;
  for (const { uid, daysFromNow, start, end, isCancelled } of samples) {
    const day = shiftDay(today, daysFromNow);
    const daysBefore = count =>
      new Date(Math.min(campusInstant(shiftDay(day, -count), start), date)).toISOString();
    const id = `sample-${crypto.randomUUID()}`;
    const problem = await insertBooking(db, { id, uid, day, start, end, createdAt: daysBefore(2) });
    if (!problem && isCancelled) {
      await cancelBooking(db.run, { id, cancelledBy: uid, cancelledAt: daysBefore(1) });
    }
  }
}
