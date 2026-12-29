// The database adapter, sample data and HTTP server behind npm start.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deleteDatabase, openDatabase } from '../scripts/lib/database.mjs';
import { fillTestSite, seedDemoData } from '../scripts/lib/demo-data.mjs';
import { REVIEWER_EMAIL, createReviewServer } from '../scripts/lib/review-server.mjs';
import {
  DEMO_ENV, TODAY, TOMORROW, addProfile, addReservation, countRows, createSite
} from './helpers.js';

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
  const insert = site.env.DB.prepare(
    "INSERT INTO discord_reminders(booking_id, recipient, day, start) VALUES (?, ?, '', 0)");
  await assert.rejects(site.env.DB.batch([insert.bind('a', ''), insert.bind('a', '')]), /UNIQUE/);
  assert.equal(countRows(site, 'discord_reminders'), 0);
});

test('concurrent batches do not interfere with each other', async t => {
  const site = createSite(t);
  const insert = site.env.DB.prepare(
    "INSERT INTO discord_reminders(booking_id, recipient, day, start) VALUES (?, ?, '', 0)");
  await Promise.all(['a', 'b', 'c'].map(id =>
    site.env.DB.batch([insert.bind(id, ''), insert.bind(`${id}2`, '')])));
  assert.equal(countRows(site, 'discord_reminders'), 6);
});

const findBookings = site => site.sqlite.prepare('SELECT * FROM demo_reservations ORDER BY day, start').all();

test('sample data has past, cancelled, current and upcoming bookings', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  const bookings = findBookings(site);
  assert.ok(bookings.some(booking => booking.day < TODAY && !booking.cancelled_at));
  assert.ok(bookings.some(booking => booking.cancelled_at));
  assert.ok(bookings.some(booking => booking.day === TODAY));
  assert.ok(bookings.some(booking => booking.day > TODAY));
});

test('sample data is fictional and stays out of the real tables', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  assert.equal(countRows(site, 'reservations'), 0);
  for (const { uid } of site.sqlite.prepare('SELECT uid FROM profiles').all()) {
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

test('samples that were cleared do not come back', async t => {
  const site = createSite(t, DEMO_ENV);
  await seedDemoData(site.env);
  site.sqlite.exec('DELETE FROM demo_reservations');
  await seedDemoData(site.env);
  assert.equal(findBookings(site).length, 0);
});

test('sample bookings never overlap existing bookings', async t => {
  const site = createSite(t, DEMO_ENV);
  addProfile(site, { uid: 'demo:sample' });
  addReservation(site, { id: 'today', uid: 'demo:sample', day: TODAY, start: 0, end: 1440 });
  addReservation(site, { id: 'tomorrow', uid: 'demo:sample', day: TOMORROW, start: 630, end: 660 });
  await seedDemoData(site.env);

  const active = findBookings(site).filter(booking => !booking.cancelled_at);
  for (const [index, booking] of active.entries()) {
    const next = active[index + 1];
    assert.ok(next?.day !== booking.day || next.start >= booking.end, `${booking.id} overlaps`);
  }
});

test('the hosted test site gets past, upcoming and cancelled samples, none made in the future', async t => {
  const site = createSite(t, DEMO_ENV);
  await fillTestSite(site.env);
  const bookings = findBookings(site);
  const now = new Date().toISOString();
  assert.ok(bookings.length > 40);
  assert.ok(bookings.filter(booking => booking.day > TODAY).length > 10);
  assert.ok(bookings.filter(booking => booking.cancelled_at).length > 5);
  assert.ok(bookings.every(booking => booking.created_at <= now && !(booking.cancelled_at > now)));
  for (const { intra_login: login } of site.sqlite.prepare('SELECT intra_login FROM profiles').all()) {
    assert.match(login, /^(sample_|teststudent$)/);
  }
});

test('the hosted samples are added once, even when testers were there first', async t => {
  const site = createSite(t, DEMO_ENV);
  addProfile(site, { uid: 'demo:staff', role: 'staff' });
  addProfile(site, { uid: 'tester' });
  addReservation(site, { id: 'tester', uid: 'tester', day: TOMORROW, start: 0, end: 1440 });
  await fillTestSite(site.env);
  assert.deepEqual(findBookings(site).filter(row => row.day === TOMORROW).map(row => row.id), ['tester']);

  site.sqlite.exec("DELETE FROM demo_reservations WHERE id LIKE 'sample-%'");
  await fillTestSite(site.env);
  assert.equal(findBookings(site).length, 1);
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
