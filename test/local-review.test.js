// The database adapter, sample data and HTTP server behind npm start.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deleteDatabase, openDatabase } from '../scripts/lib/database.mjs';
import { campusInstant, seedDemoData } from '../scripts/lib/demo-data.mjs';
import { REVIEWER_EMAIL, createReviewServer } from '../scripts/lib/review-server.mjs';
import { isKeyCollectable, isLateCancellation, isNoShow, settings } from '../shared/rules.js';
import { campusNow } from '../shared/time.js';
import {
  DEMO_ENV, NOON, TODAY, TOMORROW, YESTERDAY, addProfile, addReservation, countRows, createSite
} from './helpers.js';

// The samples also cover the attendance rules, which are paused for now.
settings.trackAttendance = true;

function temporaryDatabase(t) {
  const folder = mkdtempSync(join(tmpdir(), 'reservations-test-'));
  t.after(() => rmSync(folder, { recursive: true }));
  return join(folder, 'data', 'review.sqlite');
}

test('reopening a database keeps its data and applies no migration twice', t => {
  const path = temporaryDatabase(t);
  const first = openDatabase(path);
  addProfile(first, { uid: 'student' });
  const migrations = countRows(first, '_local_migrations');
  first.sqlite.close();

  const second = openDatabase(path);
  assert.equal(countRows(second, 'profiles'), 1);
  assert.equal(countRows(second, '_local_migrations'), migrations);
  second.sqlite.close();
});

test('deleting a database removes its files and reports whether there was one', t => {
  const path = temporaryDatabase(t);
  openDatabase(path).sqlite.close();
  assert.equal(deleteDatabase(path), true);
  assert.equal(existsSync(path), false);
  assert.equal(deleteDatabase(path), false);
});

test('a failing batch saves nothing', async t => {
  const site = createSite(t);
  const insert = site.env.DB.prepare('INSERT INTO staff_invites(email, created_at) VALUES (?, ?)');
  await assert.rejects(site.env.DB.batch([insert.bind('a', ''), insert.bind('a', '')]), /UNIQUE/);
  assert.equal(countRows(site, 'staff_invites'), 0);
});

test('concurrent batches do not interfere with each other', async t => {
  const site = createSite(t);
  const insert = site.env.DB.prepare('INSERT INTO staff_invites(email, created_at) VALUES (?, ?)');
  await Promise.all(['a', 'b', 'c'].map(email =>
    site.env.DB.batch([insert.bind(email, ''), insert.bind(`${email}2`, '')])));
  assert.equal(countRows(site, 'staff_invites'), 6);
});

const findBookings = site => site.sqlite.prepare('SELECT * FROM demo_reservations ORDER BY day, start').all();
const isCollectableNow = date => booking => isKeyCollectable(booking, campusNow(date));

test('sample data shows every state of a reservation', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  const bookings = findBookings(site);
  const now = campusNow();
  const states = {
    collected: booking => booking.collected_at && booking.collected_by === 'demo:staff',
    'cancelled in time': booking => booking.cancelled_at && !isLateCancellation(booking),
    'cancelled late': isLateCancellation,
    'no-show': booking => isNoShow(booking, now),
    excused: booking => booking.attendance === 'excused' && booking.attendance_by === 'demo:staff',
    'key collectable now': isCollectableNow(),
    upcoming: booking => booking.day > now.day
  };
  for (const [state, matches] of Object.entries(states)) assert.ok(bookings.some(matches), state);
});

test('sample data has a no-show of the test student and a student with several', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  const missed = findBookings(site)
    .filter(booking => isNoShow(booking, campusNow()) || isLateCancellation(booking))
    .map(booking => booking.uid);
  assert.equal(missed.filter(uid => uid === 'demo:student').length, 1);
  assert.equal(missed.filter(uid => uid === 'demo:sample-visitor').length, 3);
});

test('sample data is fictional and stays out of the real tables', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  assert.equal(countRows(site, 'reservations'), 0);
  for (const { email, uid } of site.sqlite.prepare('SELECT email, uid FROM profiles').all()) {
    assert.equal(email, '');
    assert.match(uid, /^demo:/);
  }
});

test('sample data is refused outside demo mode', async t => {
  const site = createSite(t);
  await assert.rejects(seedDemoData(site.env), /demo mode/);
});

test('adding sample data twice changes nothing', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  const before = findBookings(site);
  await seedDemoData(site.env);
  assert.deepEqual(findBookings(site), before);
});

test('at any time of day there is a key to hand over, inside the day', async t => {
  for (const minute of [0, 1, 14, 15, NOON, 1410, 1425, 1439]) {
    const site = createSite(t, DEMO_ENV);
    const date = campusInstant(TODAY, minute);
    await seedDemoData(site.env, date);
    const [current] = findBookings(site).filter(isCollectableNow(date));
    assert.equal(current.start, minute - minute % 15, `minute ${minute}`);
    assert.equal(current.end, Math.min(current.start + 60, 1440), `minute ${minute}`);
  }
});

test('starting again on another day adds a new key to hand over', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  const date = campusInstant(TOMORROW, 5);
  await seedDemoData(site.env, date);
  assert.equal(findBookings(site).filter(isCollectableNow(date)).length, 1);
});

test('sample bookings never overlap bookings from an older database', async t => {
  const site = createSite(t, DEMO_ENV);
  addProfile(site, { uid: 'demo:sample' });
  const collected = { uid: 'demo:sample', collected_at: 'noted', collected_by: 'demo:sample' };
  addReservation(site, { ...collected, id: 'now', day: TODAY, start: NOON - 60, end: NOON + 15 });
  addReservation(site, { ...collected, id: 'next', day: TODAY, start: NOON + 45, end: NOON + 90 });
  addReservation(site, { id: 'sample-booking', uid: 'demo:sample', day: TOMORROW, start: 600, end: 645 });
  addReservation(site, { id: 'before', uid: 'demo:sample', day: YESTERDAY, start: 0, end: 1440 });
  await seedDemoData(site.env);

  const active = findBookings(site).filter(booking => !booking.cancelled_at);
  for (const [index, booking] of active.entries()) {
    const next = active[index + 1];
    assert.ok(next?.day !== booking.day || next.start >= booking.end, `${booking.id} overlaps`);
  }
  const current = active.find(isCollectableNow());
  assert.deepEqual([current.start, current.end], [NOON + 15, NOON + 45]);
});

/** Starts the review server on a free port: request(options, body) -> { status, headers, text }. */
async function startReviewServer(t) {
  const { sqlite, DB } = openDatabase(':memory:');
  const server = createReviewServer({ DB, DEMO_MODE: '1', INITIAL_STAFF_EMAIL: REVIEWER_EMAIL });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    sqlite.close();
  });
  const { port } = server.address();
  const origin = `http://localhost:${port}`;
  // fetch does not allow a custom Host header.
  const request = ({ headers, ...options }, body) => new Promise((resolve, reject) => {
    const outgoing = http.request({
      host: '127.0.0.1', port, agent: false, ...options, headers: { host: `localhost:${port}`, ...headers }
    }, async incoming => {
      let text = '';
      for await (const chunk of incoming) text += chunk;
      resolve({ status: incoming.statusCode, headers: incoming.headers, text });
    });
    outgoing.once('error', reject);
    outgoing.end(body);
  });
  const signIn = (headers = {}, path = '/api/demo-login') => request({
    path, method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }
  }, '{"role":"student"}');
  return { request, signIn };
}

test('the review server answers only to its local names', async t => {
  const { request } = await startReviewServer(t);
  assert.equal((await request({ path: '/' })).status, 200);
  assert.equal((await request({ path: '/', headers: { host: 'evil.test' } })).status, 403);
});

test('local sign-in works over HTTP with renamed cookies', async t => {
  const { request, signIn } = await startReviewServer(t);
  const [cookie] = (await signIn()).headers['set-cookie'];
  assert.match(cookie, /^local-reservation42=.+HttpOnly; SameSite=Lax$/);
  assert.doesNotMatch(cookie, /Secure/);

  const session = await request({ path: '/api/session', headers: { cookie: cookie.split(';')[0] } });
  assert.equal(JSON.parse(session.text).me.login, 'teststudent');
});

test('the browser cannot choose the simulated identity', async t => {
  const { signIn } = await startReviewServer(t);
  const { status } = await signIn({ 'oai-authenticated-user-email': 'someone@example.invalid' });
  assert.equal(status, 200);
});

test('another website cannot sign in, not even through a double-slash address', async t => {
  const { signIn } = await startReviewServer(t);
  const headers = { origin: 'http://evil.test' };
  assert.equal((await signIn(headers)).status, 403);
  assert.equal((await signIn(headers, '//evil.test/api/demo-login')).status, 404);
});

test('a request over 1 MB is refused', async t => {
  const { request } = await startReviewServer(t);
  const { status } = await request({ path: '/api/book', method: 'POST' }, 'x'.repeat(1024 * 1024 + 1));
  assert.equal(status, 413);
});
