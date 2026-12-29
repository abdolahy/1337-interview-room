import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasEnded, hasStarted, isBookableDay, isCancellable, isReminderDue, isValidRange } from '../shared/rules.js';
import { campusNow, formatMinute, isValidDay, shiftDay } from '../shared/time.js';

const DAY = '2026-06-15';
const reservation = { day: DAY, start: 600, end: 660, cancelled_at: null };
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

test('a reservation can be cancelled until it starts', () => {
  assert.equal(isCancellable(reservation, at(599)), true);
  assert.equal(isCancellable(reservation, at(600)), false);
  assert.equal(isCancellable({ ...reservation, cancelled_at: 'noted' }, at(500)), false);
});

test('a reminder is due from 30 minutes before the start until the start', () => {
  assert.deepEqual([569, 570, 599, 600].map(minute => isReminderDue(reservation, at(minute))), [false, true, true, false]);
  const early = { ...reservation, start: 15, end: 60 };
  assert.equal(isReminderDue(early, at(1424, '2026-06-14')), false);
  assert.equal(isReminderDue(early, at(1425, '2026-06-14')), true);
  assert.equal(isReminderDue(early, at(0)), true);
});
