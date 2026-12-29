// Fictional bookings that let a reviewer see every state of a reservation.

import { DAY_MINUTES, KEY_LEAD_MINUTES, SLOT_MINUTES, isKeyCollectable } from '../../shared/rules.js';
import { campusNow, shiftDay } from '../../shared/time.js';
import { cancelBooking, queries } from '../../worker/bookings.js';
import { isDemo } from '../../worker/config.js';

const MINUTE_MS = 60 * 1000;
const CURRENT_BOOKING_MINUTES = 60;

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

// `daysAgo` and `daysAhead` count from the day the sample is added.
const PAST = [
  { id: 'sample-past-1', uid: TEST_STUDENT, daysAgo: 5, start: 13 * 60, end: 13 * 60 + 30, outcome: 'no-show' },
  { id: 'sample-past-2', uid: CANDIDATE, daysAgo: 4, start: 11 * 60, end: 12 * 60, outcome: 'excused' },
  { id: 'sample-past-3', uid: VISITOR, daysAgo: 4, start: 15 * 60, end: 15 * 60 + 45, outcome: 'no-show' },
  { id: 'sample-past-4', uid: STUDENT, daysAgo: 3, start: 10 * 60, end: 10 * 60 + 45, outcome: 'collected' },
  { id: 'sample-past-5', uid: CANDIDATE, daysAgo: 2, start: 14 * 60, end: 15 * 60, outcome: 'collected' },
  { id: 'sample-past-6', uid: VISITOR, daysAgo: 2, start: 16 * 60, end: 16 * 60 + 30, outcome: 'cancelled late' },
  { id: 'sample-past-7', uid: STUDENT, daysAgo: 1, start: 9 * 60 + 30, end: 10 * 60, outcome: 'cancelled early' },
  { id: 'sample-past-8', uid: VISITOR, daysAgo: 1, start: 16 * 60, end: 16 * 60 + 30, outcome: 'no-show' }
];

const UPCOMING = [
  { uid: STUDENT, daysAhead: 1, start: 10 * 60, end: 10 * 60 + 45 },
  { uid: CANDIDATE, daysAhead: 1, start: 15 * 60, end: 16 * 60 },
  { uid: VISITOR, daysAhead: 3, start: 11 * 60, end: 11 * 60 + 30 }
];

/** The moment when campus clocks show this day and minute. */
export function campusInstant(day, minute) {
  const asUtc = time => Date.parse(`${time.day}T00:00:00Z`) + time.minute * MINUTE_MS;
  const wanted = asUtc({ day, minute });
  const campusOffset = asUtc(campusNow(new Date(wanted))) - wanted;
  return new Date(wanted - campusOffset);
}

/** Safe on every start: it only adds what is missing and never overlaps a booking. */
export async function seedDemoData(env, date = new Date()) {
  if (!isDemo(env)) throw new Error('Sample data is only for demo mode.');
  const db = queries(env);
  const now = campusNow(date);
  await addProfiles(db, date);
  await addPastBookings(db, now);
  await addCurrentBooking(db, now);
  await addUpcomingBookings(db, now, date);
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

/**
 * Adds a booking unless it overlaps another. The Worker's insertBooking refuses
 * past days and today, which the samples need. Returns whether it was added.
 */
async function insertSample({ run }, { id, uid, day, start, end, createdAt }) {
  const result = await run(
    `INSERT INTO reservations(id, uid, day, start, end, created_at, notified_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM reservations
       WHERE day = ? AND cancelled_at IS NULL AND start < ? AND end > ?
     )`,
    id, uid, day, start, end, createdAt.toISOString(), createdAt.toISOString(),
    day, end, start
  );
  return Boolean(result.meta.changes);
}

async function addPastBookings(db, now) {
  for (const { id, uid, daysAgo, start, end, outcome } of PAST) {
    if (await db.first('SELECT id FROM reservations WHERE id = ?', id)) continue;
    const day = shiftDay(now.day, -daysAgo);
    const createdAt = campusInstant(shiftDay(day, -2), start);
    if (await insertSample(db, { id, uid, day, start, end, createdAt })) {
      await recordOutcome(db, { id, uid, day, start, end, outcome });
    }
  }
}

/** A no-show needs no record: it is a booking whose key nobody collected. */
async function recordOutcome({ run }, { id, uid, day, start, end, outcome }) {
  const cancelAt = instant => cancelBooking(run, { id, cancelledBy: uid, cancelledAt: instant.toISOString() });
  if (outcome === 'cancelled early') await cancelAt(campusInstant(shiftDay(day, -1), start));
  if (outcome === 'cancelled late') await cancelAt(campusInstant(day, start - 60));
  if (outcome === 'collected') {
    await run(
      'UPDATE reservations SET collected_at = ?, collected_by = ? WHERE id = ?',
      campusInstant(day, start - 10).toISOString(), STAFF, id
    );
  }
  if (outcome === 'excused') {
    await run(
      "UPDATE reservations SET attendance = 'excused', attendance_by = ?, attendance_at = ? WHERE id = ?",
      STAFF, campusInstant(day, end).toISOString(), id
    );
  }
}

/** Makes sure that there is a booking today whose key staff can hand over right now. */
async function addCurrentBooking(db, now) {
  const bookings = await db.all(
    'SELECT * FROM reservations WHERE day = ? AND cancelled_at IS NULL ORDER BY start',
    now.day
  );
  if (bookings.some(booking => isKeyCollectable(booking, now))) return;

  // When the current quarter-hour is taken, a slightly later start is still collectable.
  const quarter = now.minute - now.minute % SLOT_MINUTES;
  for (let start = quarter; start <= quarter + KEY_LEAD_MINUTES; start += SLOT_MINUTES) {
    const next = bookings.find(booking => booking.end > start);
    const end = Math.min(start + CURRENT_BOOKING_MINUTES, next?.start ?? DAY_MINUTES, DAY_MINUTES);
    if (end <= start) continue;
    await insertSample(db, {
      id: `sample-today-${crypto.randomUUID()}`,
      uid: STUDENT,
      day: now.day,
      start,
      end,
      createdAt: campusInstant(shiftDay(now.day, -1), start)
    });
    return;
  }
}

async function addUpcomingBookings(db, now, date) {
  const existing = await db.first(
    "SELECT id FROM reservations WHERE id LIKE 'sample-upcoming-%' AND day > ? AND cancelled_at IS NULL",
    now.day
  );
  if (existing) return;
  for (const { uid, daysAhead, start, end } of UPCOMING) {
    await insertSample(db, {
      id: `sample-upcoming-${crypto.randomUUID()}`,
      uid,
      day: shiftDay(now.day, daysAhead),
      start,
      end,
      createdAt: date
    });
  }
}
