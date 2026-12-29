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
const PAST = [
  { uid: TEST_STUDENT, daysFromNow: -5, start: 13 * 60, end: 13 * 60 + 30 },
  { uid: CANDIDATE, daysFromNow: -4, start: 11 * 60, end: 12 * 60 },
  { uid: VISITOR, daysFromNow: -4, start: 15 * 60, end: 15 * 60 + 45 },
  { uid: STUDENT, daysFromNow: -3, start: 10 * 60, end: 10 * 60 + 45 },
  { uid: CANDIDATE, daysFromNow: -2, start: 14 * 60, end: 15 * 60 },
  { uid: STUDENT, daysFromNow: -1, start: 9 * 60 + 30, end: 10 * 60, isCancelled: true },
  { uid: VISITOR, daysFromNow: -1, start: 16 * 60, end: 16 * 60 + 30 }
];

const UPCOMING = [
  { uid: CANDIDATE, daysFromNow: 0, start: 14 * 60, end: 14 * 60 + 45 },
  { uid: STUDENT, daysFromNow: 1, start: 10 * 60, end: 10 * 60 + 45 },
  { uid: CANDIDATE, daysFromNow: 1, start: 15 * 60, end: 16 * 60 },
  { uid: VISITOR, daysFromNow: 3, start: 11 * 60, end: 11 * 60 + 30 }
];

/** The moment when campus clocks show this day and minute. */
export function campusInstant(day, minute) {
  const asUtc = time => Date.parse(`${time.day}T00:00:00Z`) + time.minute * MINUTE_MS;
  const wanted = asUtc({ day, minute });
  const campusOffset = asUtc(campusNow(new Date(wanted))) - wanted;
  return new Date(wanted - campusOffset);
}

/**
 * Safe on every start. Past samples are added once, and upcoming ones again when
 * none are left. A sample never overlaps another booking.
 */
export async function seedDemoData(env, date = new Date()) {
  if (!isDemo(env)) throw new Error('Sample data is only for demo mode.');
  const db = queries(env);
  const today = campusNow(date).day;
  await addProfiles(db, date);

  const hasSampleAfter = day =>
    db.first("SELECT id FROM reservations WHERE id LIKE 'sample-%' AND day > ? AND cancelled_at IS NULL", day);
  if (!await hasSampleAfter('')) await addSamples(db, PAST, today);
  if (!await hasSampleAfter(today)) await addSamples(db, UPCOMING, today);
}

async function addProfiles({ run }, date) {
  for (const { uid, login, role } of PROFILES) {
    await run(
      `INSERT OR IGNORE INTO profiles(uid, email, login, intra_login, role, approved, created_at)
       VALUES (?, '', ?, ?, ?, 1, ?)`,
      uid, uid, login, role, date.toISOString()
    );
  }
}

/** Each sample was booked two days ahead and, if cancelled, cancelled one day ahead. */
async function addSamples({ run }, samples, today) {
  for (const { uid, daysFromNow, start, end, isCancelled } of samples) {
    const day = shiftDay(today, daysFromNow);
    const daysBefore = count => campusInstant(shiftDay(day, -count), start).toISOString();
    const id = `sample-${crypto.randomUUID()}`;
    const wasAdded = await insertBooking(run, { id, uid, day, start, end, createdAt: daysBefore(2) });
    if (wasAdded && isCancelled) {
      await cancelBooking(run, { id, cancelledBy: uid, cancelledAt: daysBefore(1) });
    }
  }
}
