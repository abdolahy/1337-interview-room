// Time that a no-show releases can be booked on the same day.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOOKED_EARLIER, TODAY,
  addProfile, addReservation, createSite, platformHeaders, setCampusTime
} from './helpers.js';
import { settings } from '../shared/rules.js';

// These rules are paused on the site for now.
settings.trackAttendance = true;

const staff = platformHeaders('staff');
const late = platformHeaders('late');
const quick = platformHeaders('quick');
const third = platformHeaders('third');

/** A site where the student 'late' has not collected the key for 10:00 to 11:00. */
function createMissedSite(t, minute = 616) {
  const site = createSite(t);
  addProfile(site, { uid: 'staff', role: 'staff' });
  for (const uid of ['late', 'quick', 'third']) addProfile(site, { uid });
  addReservation(site, {
    id: 'missed', uid: 'late', day: TODAY, start: 600, end: 660, created_at: BOOKED_EARLIER
  });
  setCampusTime(t, TODAY, minute);
  const book = (who, start, end) => site.post('/api/book', who, { day: TODAY, start, end, agree: true });
  const bookId = async (who, start, end) => (await (await book(who, start, end)).json()).id;
  const collect = id => site.post('/api/collect', staff, { id });
  const readCalendar = async who => (await site.get(`/api/calendar?from=${TODAY}`, who)).json();
  return { ...site, book, bookId, collect, readCalendar };
}

test('the time stays reserved during the 15 minutes of grace', async t => {
  const site = createMissedSite(t, 614);
  assert.equal((await site.book(quick, 630, 660)).status, 400);
  assert.deepEqual((await site.readCalendar(quick)).open, []);
});

test('released time can be booked from the first minute after the grace period', async t => {
  const site = createMissedSite(t, 615);
  assert.deepEqual((await site.readCalendar(quick)).open, [{ day: TODAY, start: 615, end: 660 }]);
  assert.equal((await site.book(quick, 615, 660)).status, 200);
});

test('a same-day booking must lie in the future and inside the released time', async t => {
  const site = createMissedSite(t);
  for (const [start, end] of [[615, 645], [600, 660], [630, 675], [660, 690], [720, 750]]) {
    assert.equal((await site.book(quick, start, end)).status, 400, `${start}-${end}`);
  }
  assert.equal((await site.book(quick, 630, 660)).status, 200);
});

test('only one of two students racing for released time gets it', async t => {
  const site = createMissedSite(t);
  const responses = await Promise.all([site.book(quick, 630, 660), site.book(third, 630, 645)]);
  assert.equal(responses.filter(({ status }) => status === 200).length, 1);
});

test('the rest of the released time stays open after a shorter booking', async t => {
  const site = createMissedSite(t);
  await site.book(quick, 630, 645);
  assert.deepEqual((await site.readCalendar(third)).open, [{ day: TODAY, start: 645, end: 660 }]);
  assert.equal((await site.book(third, 645, 660)).status, 200);
});

test('once the time is rebooked, only the new student can collect the key', async t => {
  const site = createMissedSite(t);
  const replacement = await site.bookId(quick, 630, 660);
  assert.equal((await site.collect('missed')).status, 409);
  assert.equal((await site.collect(replacement)).status, 200);
});

test('a late student who collects the key first keeps the room', async t => {
  const site = createMissedSite(t);
  assert.equal((await site.collect('missed')).status, 200);
  assert.deepEqual((await site.readCalendar(quick)).open, []);
  assert.equal((await site.book(quick, 630, 660)).status, 400);
});

test('correcting the no-show as attended closes the released time', async t => {
  const site = createMissedSite(t);
  await site.post('/api/attendance', staff, { id: 'missed', attendance: 'attended' });
  assert.deepEqual((await site.readCalendar(quick)).open, []);
  assert.equal((await site.book(quick, 630, 660)).status, 400);
});

test('cancelling the replacement releases the time again', async t => {
  const site = createMissedSite(t);
  const replacement = await site.bookId(quick, 630, 660);
  assert.deepEqual((await site.readCalendar(third)).open, []);
  assert.equal((await site.post('/api/cancel', quick, { id: replacement })).status, 200);
  assert.deepEqual((await site.readCalendar(third)).open, [{ day: TODAY, start: 630, end: 660 }]);
  assert.equal((await site.book(third, 630, 660)).status, 200);
});

test('the calendar shows a no-show and its replacement without identities', async t => {
  const site = createMissedSite(t);
  const replacement = await site.bookId(quick, 630, 660);
  assert.deepEqual(await site.readCalendar(third), {
    rows: [
      { day: TODAY, start: 600, end: 630, own_id: null },
      { day: TODAY, start: 630, end: 660, own_id: null }
    ],
    open: []
  });
  const ownIds = async who => (await site.readCalendar(who)).rows.map(row => row.own_id);
  assert.deepEqual(await ownIds(late), ['missed', null]);
  assert.deepEqual(await ownIds(quick), [null, replacement]);
});

test('a replacement that is missed too leaves one open range', async t => {
  const site = createMissedSite(t);
  await site.book(quick, 630, 645);
  setCampusTime(t, TODAY, 645);
  const { rows, open } = await site.readCalendar(third);
  assert.deepEqual(open, [{ day: TODAY, start: 645, end: 660 }]);
  assert.deepEqual(rows.map(({ start, end }) => [start, end]), [[600, 630], [630, 645]]);
});

test('an excused no-show still releases its time', async t => {
  const site = createMissedSite(t);
  await site.post('/api/attendance', staff, { id: 'missed', attendance: 'excused' });
  assert.equal((await site.readCalendar(quick)).open.length, 1);
  assert.equal((await site.book(quick, 630, 660)).status, 200);
});

test('bookings never overlap on the calendar when a rebooked no-show is corrected', async t => {
  const site = createMissedSite(t);
  await site.book(quick, 630, 660);
  assert.equal((await site.post('/api/attendance', staff, { id: 'missed', attendance: 'attended' })).status, 200);
  const { rows, open } = await site.readCalendar(third);
  assert.deepEqual(rows.map(({ start, end }) => [start, end]), [[600, 630], [630, 660]]);
  assert.deepEqual(open, []);
});
