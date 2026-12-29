import assert from 'node:assert/strict';
import { test } from 'node:test';
import { campusInstant } from '../scripts/lib/demo-data.mjs';
import {
  hasEnded, hasStarted, isBookableDay, isCancellable, isKeyCollectable, isKeyMissed,
  isLateCancellation, isNoShow, isValidRange, releaseNoShows, settings
} from '../shared/rules.js';
import { campusNow, formatMinute, isValidDay, shiftDay } from '../shared/time.js';

// These rules are paused on the site for now.
settings.trackAttendance = true;

const DAY = '2026-06-15';
const reservation = {
  uid: 'student', day: DAY, start: 600, end: 660, created_at: '2026-06-10T09:00:00.000Z',
  notified_at: 'noted', collected_at: null, cancelled_at: null, attendance: null
};
const at = (minute, day = DAY) => ({ day, minute });

test('campus time is GMT, which Morocco has used all year since September 2026', () => {
  assert.deepEqual(campusNow(new Date('2026-12-29T23:30:00Z')), { day: '2026-12-29', minute: 1410 });
});

test('midnight is minute 0, not minute 1440', () => {
  assert.deepEqual(campusNow(new Date('2026-12-30T00:00:00Z')), { day: '2026-12-30', minute: 0 });
});

test('days shift across months, years and leap days', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDay('2028-02-28', 1), '2028-02-29');
});

test('only real calendar days are valid', () => {
  assert.equal(isValidDay('2028-02-29'), true);
  for (const day of ['2026-02-29', '2026-13-01', '2026-6-1', '', null, 20260615]) {
    assert.equal(isValidDay(day), false, String(day));
  }
});

test('minutes are shown as a 24-hour clock', () => {
  assert.deepEqual([0, 570, 1425, 1440].map(formatMinute), ['00:00', '09:30', '23:45', '24:00']);
});

test('a range may cover any quarter-hours of one day', () => {
  assert.equal(isValidRange(DAY, 600, 645), true);
  assert.equal(isValidRange(DAY, 0, 1440), true);
});

test('a range must be ordered, inside the day and on quarter-hours', () => {
  const invalid = [[645, 600], [600, 600], [-15, 30], [1425, 1455], [601, 645], [600, 640], ['600', 645]];
  for (const [start, end] of invalid) {
    assert.equal(isValidRange(DAY, start, end), false, `${start}-${end}`);
  }
  assert.equal(isValidRange('2026-02-30', 600, 645), false);
});

test('booking starts from the next calendar day', () => {
  assert.equal(isBookableDay('2026-06-14', at(0)), false);
  assert.equal(isBookableDay(DAY, at(0)), false);
  assert.equal(isBookableDay('2026-06-16', at(1439)), true);
});

test('an interview starts and ends at its exact minute', () => {
  assert.deepEqual([599, 600].map(minute => hasStarted(reservation, at(minute))), [false, true]);
  assert.deepEqual([659, 660].map(minute => hasEnded(reservation, at(minute))), [false, true]);
  assert.equal(hasEnded(reservation, at(0, '2026-06-16')), true);
  assert.equal(hasStarted(reservation, at(1439, '2026-06-14')), false);
});

test('a reservation can be cancelled until it starts, unless the key was collected', () => {
  assert.equal(isCancellable(reservation, at(599)), true);
  assert.equal(isCancellable(reservation, at(600)), false);
  assert.equal(isCancellable({ ...reservation, collected_at: 'noted' }, at(580)), false);
  assert.equal(isCancellable({ ...reservation, cancelled_at: 'noted' }, at(500)), false);
});

test('the key can be collected from 30 minutes before the start until the end', () => {
  const allowed = [569, 570, 659, 660].map(minute => isKeyCollectable(reservation, at(minute)));
  assert.deepEqual(allowed, [false, true, true, false]);
  assert.equal(isKeyCollectable(reservation, at(600, '2026-06-14')), false);
});

test('the key cannot be collected twice, after cancelling or without a Bocal notice', () => {
  for (const change of [{ collected_at: 'noted' }, { cancelled_at: 'noted' }, { notified_at: null }]) {
    assert.equal(isKeyCollectable({ ...reservation, ...change }, at(600)), false);
  }
});

test('an uncollected key becomes a no-show 15 minutes after the start', () => {
  assert.deepEqual([614, 615].map(minute => isNoShow(reservation, at(minute))), [false, true]);
  assert.equal(isNoShow(reservation, at(0, '2026-06-16')), true);
  assert.equal(isNoShow(reservation, at(1439, '2026-06-14')), false);
});

test('a collected or cancelled booking is never a no-show', () => {
  for (const change of [{ collected_at: 'noted' }, { cancelled_at: 'noted' }]) {
    assert.equal(isNoShow({ ...reservation, ...change }, at(700)), false);
  }
});

test('a staff correction clears a no-show, but the key still counts as missed', () => {
  for (const attendance of ['attended', 'excused']) {
    assert.equal(isNoShow({ ...reservation, attendance }, at(700)), false);
    assert.equal(isKeyMissed({ ...reservation, attendance }, at(700)), true);
  }
});

const cancelledAt = (instant, changes = {}) => ({
  ...reservation, cancelled_by: 'student', cancelled_at: instant.toISOString(), ...changes
});

test('a cancellation is late from campus midnight of the interview day', () => {
  const midnight = campusInstant(DAY, 0);
  assert.equal(isLateCancellation(cancelledAt(new Date(midnight - 1))), false);
  assert.equal(isLateCancellation(cancelledAt(midnight)), true);
});

test('only students cancelling a booking made in advance are late', () => {
  const instant = campusInstant(DAY, 500);
  const sameDay = campusInstant(DAY, 0).toISOString();
  assert.equal(isLateCancellation(reservation), false);
  assert.equal(isLateCancellation(cancelledAt(instant, { cancelled_by: 'staff' })), false);
  assert.equal(isLateCancellation(cancelledAt(instant, { created_at: sameDay })), false);
});

test('a no-show today releases its time from the next quarter-hour', () => {
  assert.deepEqual(releaseNoShows([reservation], at(614)), { rows: [reservation], open: [] });
  assert.deepEqual(releaseNoShows([reservation], at(616)), {
    rows: [{ ...reservation, end: 630 }], open: [{ day: DAY, start: 630, end: 660 }]
  });
});

test('a no-show releases nothing in its last minutes, on other days or once corrected', () => {
  assert.deepEqual(releaseNoShows([reservation], at(646)).open, []);
  assert.deepEqual(releaseNoShows([reservation], at(616, '2026-06-16')).open, []);
  assert.deepEqual(releaseNoShows([{ ...reservation, attendance: 'attended' }], at(616)).open, []);
});

test('a partial replacement splits the released time', () => {
  const missed = { ...reservation, end: 720 };
  const replacement = { ...reservation, start: 645, end: 675 };
  assert.deepEqual(releaseNoShows([missed, replacement], at(620)), {
    rows: [{ ...missed, end: 630 }, replacement],
    open: [{ day: DAY, start: 630, end: 645 }, { day: DAY, start: 675, end: 720 }]
  });

  // Once the replacement is running, the first booking still ends where it began.
  const running = { ...replacement, collected_at: 'noted' };
  assert.deepEqual(releaseNoShows([missed, running], at(670)), {
    rows: [{ ...missed, end: 645 }, running], open: [{ day: DAY, start: 675, end: 720 }]
  });
});
