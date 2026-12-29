import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ORIGIN, TODAY, TOMORROW, YESTERDAY,
  addProfile, addReservation, createSite, platformHeaders, setCampusTime
} from './helpers.js';

const staff = platformHeaders('staff');
const student = platformHeaders('student');
const other = platformHeaders('other');
const BOOKING = { day: TOMORROW, start: 600, end: 645, agree: true };

function createBookingSite(t) {
  const site = createSite(t);
  addProfile(site, { uid: 'staff', login: 'bocal', role: 'staff' });
  addProfile(site, { uid: 'student' });
  addProfile(site, { uid: 'other' });
  const book = (who, changes = {}) => site.post('/api/book', who, { ...BOOKING, ...changes });
  const bookId = async who => (await (await book(who)).json()).id;
  const findReservation = id => site.sqlite.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
  return { ...site, book, bookId, findReservation };
}

test('a booking is saved and the Bocal notice is recorded automatically', async t => {
  const site = createBookingSite(t);
  const saved = site.findReservation(await site.bookId(student));
  assert.deepEqual([saved.uid, saved.day, saved.start, saved.end], ['student', TOMORROW, 600, 645]);
  assert.ok(saved.notified_at);
});

test('the room is available all day without staff opening it', async t => {
  const site = createBookingSite(t);
  assert.equal((await site.book(student, { start: 0, end: 1440 })).status, 200);
});

test('same-day bookings are rejected, even just after midnight', async t => {
  const site = createBookingSite(t);
  assert.equal((await site.book(student, { day: TODAY })).status, 400);
  setCampusTime(t, TOMORROW, 0);
  assert.equal((await site.book(student)).status, 400);
});

test('tomorrow can be booked until the last minute of today', async t => {
  const site = createBookingSite(t);
  setCampusTime(t, TODAY, 1439);
  assert.equal((await site.book(student)).status, 200);
});

test('a booking requires accepting the room rules', async t => {
  const site = createBookingSite(t);
  assert.equal((await site.book(student, { agree: false })).status, 400);
});

test('a booking outside quarter-hours is rejected', async t => {
  const site = createBookingSite(t);
  assert.equal((await site.book(student, { start: 605 })).status, 400);
});

test('staff cannot book the room', async t => {
  const site = createBookingSite(t);
  assert.equal((await site.book(staff)).status, 403);
});

test('an overlapping booking is rejected and an adjacent one is accepted', async t => {
  const site = createBookingSite(t);
  await site.book(student);
  assert.equal((await site.book(other, { start: 630, end: 675 })).status, 409);
  assert.equal((await site.book(other, { start: 645, end: 675 })).status, 200);
});

test('only one of several simultaneous overlapping bookings succeeds', async t => {
  const site = createBookingSite(t);
  const responses = await Promise.all([0, 15, 30, 0, 15].map((shift, index) =>
    site.book(index % 2 ? other : student, { start: 600 + shift, end: 645 + shift })));
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409, 409, 409, 409]);
});

test("the calendar hides other students' identities and booking IDs", async t => {
  const site = createBookingSite(t);
  await site.book(student);
  const calendar = await (await site.get(`/api/calendar?from=${TOMORROW}`, other)).json();
  assert.deepEqual(calendar, {
    rows: [{ day: TOMORROW, start: 600, end: 645, own_id: null }], open: []
  });
});

test('the calendar marks your own booking', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  const { rows } = await (await site.get(`/api/calendar?from=${TOMORROW}`, student)).json();
  assert.equal(rows[0].own_id, id);
});

test('the calendar covers seven days and needs a valid first day', async t => {
  const site = createBookingSite(t);
  const last = { uid: 'student', start: 600, end: 645 };
  addReservation(site, { ...last, id: 'day-7', day: '2026-06-21' });
  addReservation(site, { ...last, id: 'day-8', day: '2026-06-22' });
  const { rows } = await (await site.get(`/api/calendar?from=${TODAY}`, student)).json();
  assert.deepEqual(rows.map(row => row.day), ['2026-06-21']);
  assert.equal((await site.get('/api/calendar?from=soon', student)).status, 400);
});

test('students see only their own bookings in their list', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  const list = async who => (await (await site.get('/api/mine', who)).json()).rows.map(row => row.id);
  assert.deepEqual(await list(student), [id]);
  assert.deepEqual(await list(other), []);
});

test('students cannot open the staff records', async t => {
  const site = createBookingSite(t);
  assert.equal((await site.get('/api/staff', student)).status, 403);
});

test('a cancelled booking frees the time for someone else', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  assert.equal((await site.post('/api/cancel', student, { id })).status, 200);
  assert.equal((await site.book(other)).status, 200);
});

test("a student cannot cancel another student's booking", async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  assert.equal((await site.post('/api/cancel', other, { id })).status, 404);
  assert.equal(site.findReservation(id).cancelled_at, null);
});

test('staff can cancel a booking and the records name who did', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  assert.equal((await site.post('/api/cancel', staff, { id })).status, 200);
  const { rows } = await (await site.get('/api/staff', staff)).json();
  assert.equal(rows[0].canceller_login, 'bocal');
  assert.ok(rows[0].cancelled_at);
});

test('a booking cannot be cancelled twice', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  await site.post('/api/cancel', student, { id });
  assert.equal((await site.post('/api/cancel', student, { id })).status, 400);
});

test('nobody can cancel a booking that has started or whose key was collected', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  setCampusTime(t, TOMORROW, 590);
  await site.post('/api/collect', staff, { id });
  assert.equal((await site.post('/api/cancel', staff, { id })).status, 400);

  addReservation(site, { id: 'started', uid: 'student', day: TODAY, start: 700, end: 730 });
  setCampusTime(t, TODAY, 700);
  assert.equal((await site.post('/api/cancel', student, { id: 'started' })).status, 400);
  assert.equal((await site.post('/api/cancel', staff, { id: 'started' })).status, 400);
});

test('staff can record the key from 30 minutes before the start until the end', async t => {
  const attempts = [
    [YESTERDAY, 600, 400], [TODAY, 569, 400], [TODAY, 570, 200],
    [TODAY, 644, 200], [TODAY, 645, 400], [TOMORROW, 600, 400]
  ];
  for (const [day, minute, expected] of attempts) {
    const site = createBookingSite(t);
    addReservation(site, { id: 'interview', uid: 'student', day: TODAY, start: 600, end: 645 });
    setCampusTime(t, day, minute);
    const { status } = await site.post('/api/collect', staff, { id: 'interview' });
    assert.equal(status, expected, `${day} minute ${minute}`);
  }
});

test('the key for an interview just after midnight is collectable only that day', async t => {
  const site = createBookingSite(t);
  addReservation(site, { id: 'midnight', uid: 'student', day: TODAY, start: 0, end: 30 });
  setCampusTime(t, YESTERDAY, 1435);
  assert.equal((await site.post('/api/collect', staff, { id: 'midnight' })).status, 400);
  setCampusTime(t, TODAY, 0);
  assert.equal((await site.post('/api/collect', staff, { id: 'midnight' })).status, 200);
});

test('the key is recorded once, and only by staff', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  setCampusTime(t, TOMORROW, 600);
  assert.equal((await site.post('/api/collect', student, { id })).status, 403);
  assert.equal((await site.post('/api/collect', staff, { id })).status, 200);
  assert.equal((await site.post('/api/collect', staff, { id })).status, 400);
});

test('removed and unknown routes do not exist for students or staff', async t => {
  const site = createBookingSite(t);
  const id = await site.bookId(student);
  for (const path of ['/api/open', '/api/close', '/api/return', '/api/notify', '/api/unknown']) {
    for (const who of [student, other, staff]) {
      assert.equal((await site.post(path, who, { id, ...BOOKING })).status, 404, path);
    }
  }
});

test('a request body must be a JSON object', async t => {
  const site = createBookingSite(t);
  for (const body of ['', '{"day":', 'text', 'null', '[]', '"text"', '42']) {
    assert.equal((await site.post('/api/book', student, body)).status, 400, body);
  }
});

test('a request must be declared as JSON', async t => {
  const site = createBookingSite(t);
  const response = await site.post('/api/book', { ...student, 'content-type': 'text/plain' }, BOOKING);
  assert.equal(response.status, 400);
});

test('changes requested by another website are rejected', async t => {
  const site = createBookingSite(t);
  const response = await site.post('/api/book', { ...student, origin: 'https://evil.test' }, BOOKING);
  assert.equal(response.status, 403);
});

test('only GET and POST are supported', async t => {
  const site = createBookingSite(t);
  const response = await site.send('/api/book', {
    method: 'DELETE', headers: { ...student, origin: ORIGIN }
  });
  assert.equal(response.status, 405);
});
