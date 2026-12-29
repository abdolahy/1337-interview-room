// No-shows, and how staff correct them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLateCancellation, isNoShow, settings } from '../shared/rules.js';
import { campusNow } from '../shared/time.js';
import {
  BOOKED_EARLIER, TODAY, TOMORROW, YESTERDAY,
  addProfile, addReservation, createSite, platformHeaders, setCampusTime
} from './helpers.js';

// These rules are paused on the site for now.
settings.trackAttendance = true;

const staff = platformHeaders('staff');
const student = platformHeaders('student');

/** A site with one interview today from 10:00 to 11:00. */
function createInterviewSite(t, minute = 660) {
  const site = createSite(t);
  addProfile(site, { uid: 'staff', login: 'bocal', role: 'staff' });
  addProfile(site, { uid: 'student' });
  addReservation(site, {
    id: 'interview', uid: 'student', day: TODAY, start: 600, end: 660, created_at: BOOKED_EARLIER
  });
  setCampusTime(t, TODAY, minute);
  const correct = (attendance, who = staff, id = 'interview') =>
    site.post('/api/attendance', who, { id, attendance });
  const readRecord = async () => (await (await site.get('/api/staff', staff)).json()).rows
    .find(row => row.id === 'interview');
  return { ...site, correct, readRecord };
}

test('staff can correct a no-show and the records name who did', async t => {
  for (const attendance of ['attended', 'excused']) {
    const site = createInterviewSite(t);
    assert.equal(isNoShow(await site.readRecord(), campusNow()), true);
    assert.equal((await site.correct(attendance)).status, 200);

    const record = await site.readRecord();
    assert.deepEqual([record.attendance, record.corrector_login], [attendance, 'bocal']);
    assert.ok(record.attendance_at);
    assert.equal(isNoShow(record, campusNow()), false);
  }
});

test('removing a correction restores the no-show', async t => {
  const site = createInterviewSite(t);
  await site.correct('excused');
  assert.equal((await site.correct(null)).status, 200);
  const record = await site.readRecord();
  assert.deepEqual([record.attendance, record.attendance_by, record.attendance_at], [null, null, null]);
  assert.equal(isNoShow(record, campusNow()), true);
});

test('students cannot correct attendance', async t => {
  const site = createInterviewSite(t);
  assert.equal((await site.correct('attended', student)).status, 403);
  assert.equal((await site.readRecord()).attendance, null);
});

test('students see a correction in their own list', async t => {
  const site = createInterviewSite(t);
  await site.correct('excused');
  const { rows } = await (await site.get('/api/mine', student)).json();
  assert.equal(rows[0].attendance, 'excused');
});

test('only known corrections of existing bookings are accepted', async t => {
  const site = createInterviewSite(t);
  for (const value of ['late', '', true, ['attended']]) {
    assert.equal((await site.correct(value)).status, 400, String(value));
  }
  assert.equal((await site.correct('attended', staff, 'unknown')).status, 404);
});

test('attendance can be corrected from 15 minutes after the start, and on later days', async t => {
  const attempts = [[YESTERDAY, 700, 400], [TODAY, 614, 400], [TODAY, 615, 200], [TOMORROW, 0, 200]];
  for (const [day, minute, expected] of attempts) {
    const site = createInterviewSite(t);
    setCampusTime(t, day, minute);
    assert.equal((await site.correct('attended')).status, expected, `${day} minute ${minute}`);
  }
});

test('a collected or cancelled booking cannot be corrected', async t => {
  const site = createInterviewSite(t, 620);
  await site.post('/api/collect', staff, { id: 'interview' });
  assert.equal((await site.correct('excused')).status, 400);

  addReservation(site, {
    id: 'cancelled', uid: 'student', day: YESTERDAY, start: 600, end: 660, cancelled_at: 'noted'
  });
  assert.equal((await site.correct('excused', staff, 'cancelled')).status, 404);
});

test('collecting the key late clears the no-show and any correction', async t => {
  const site = createInterviewSite(t, 640);
  await site.correct('excused');
  assert.equal((await site.post('/api/collect', staff, { id: 'interview' })).status, 200);
  const record = await site.readRecord();
  assert.ok(record.collected_at);
  assert.deepEqual([record.attendance, record.attendance_by, record.attendance_at], [null, null, null]);
  assert.equal(isNoShow(record, campusNow()), false);
});

test('cancelling on the interview day is late for the student, but not for staff', async t => {
  for (const [who, expected] of [[student, true], [staff, false]]) {
    const site = createInterviewSite(t, 0);
    assert.equal((await site.post('/api/cancel', who, { id: 'interview' })).status, 200);
    assert.equal(isLateCancellation(await site.readRecord()), expected);
  }
});

test('cancelling the evening before is not late', async t => {
  const site = createInterviewSite(t);
  setCampusTime(t, YESTERDAY, 1439);
  await site.post('/api/cancel', student, { id: 'interview' });
  assert.equal(isLateCancellation(await site.readRecord()), false);
});
