import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  OWNER, TODAY, TOMORROW,
  countRows, createDemoSite, createSite, DEMO_ENV, platformHeaders
} from './helpers.js';

const BOOKING = { day: TOMORROW, start: 600, end: 645, agree: true };

test('test accounts are available only to the site owner', async t => {
  const site = createSite(t, DEMO_ENV);
  assert.equal((await site.post('/api/demo-login', {}, { role: 'staff' })).status, 403);
  const visitor = platformHeaders('visitor');
  assert.equal((await site.post('/api/demo-login', visitor, { role: 'staff' })).status, 403);
});

test('test accounts do not exist outside demo mode', async t => {
  const site = createSite(t, { INITIAL_STAFF_EMAIL: DEMO_ENV.INITIAL_STAFF_EMAIL });
  assert.equal((await site.post('/api/demo-login', OWNER, { role: 'staff' })).status, 404);
});

test('demo sign-in rejects unknown roles and malformed bodies', async t => {
  const site = createSite(t, DEMO_ENV);
  for (const body of [{ role: 'admin' }, {}, '[]', 'null', '{"role":']) {
    assert.equal((await site.post('/api/demo-login', OWNER, body)).status, 400);
  }
});

test('each role signs in to its own approved test account', async t => {
  const site = await createDemoSite(t);
  for (const [headers, login] of [[site.student, 'teststudent'], [site.staff, 'teststaff']]) {
    const { me } = await (await site.get('/api/session', headers)).json();
    assert.deepEqual([me.login, me.approved], [login, 1]);
  }
});

test('a student session opens neither staff records nor the staff portal', async t => {
  const site = await createDemoSite(t);
  assert.equal((await site.get('/api/staff', site.student)).status, 403);
  const inStaffPortal = { ...site.student, 'x-room-portal': 'staff' };
  assert.equal((await site.get('/api/session', inStaffPortal)).status, 401);
});

test('signing out ends the demo session', async t => {
  const site = await createDemoSite(t);
  assert.equal((await site.post('/api/demo-logout', site.student, {})).status, 204);
  assert.equal((await site.get('/api/session', site.student)).status, 401);
});

test('the demo applies the normal booking rules', async t => {
  const site = await createDemoSite(t);
  const book = (who, changes) => site.post('/api/book', who, { ...BOOKING, ...changes });
  assert.equal((await book(site.student)).status, 200);
  assert.equal((await book(site.student, { day: TODAY })).status, 400);
  assert.equal((await book(site.staff, { start: 645, end: 660 })).status, 403);
});

test('demo bookings never reach the real tables', async t => {
  const site = await createDemoSite(t);
  await site.post('/api/book', site.student, BOOKING);
  const { rows } = await (await site.get('/api/staff', site.staff)).json();
  assert.equal(rows[0].login, 'teststudent');
  assert.equal(countRows(site, 'demo_reservations'), 1);
  assert.equal(countRows(site, 'reservations'), 0);
  assert.equal(countRows(site, 'availability'), 0);
});
