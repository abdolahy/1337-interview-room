// The password, health check and backups of the hosted test version.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { backUpDaily } from '../scripts/lib/backups.mjs';
import { openDatabase } from '../scripts/lib/database.mjs';
import { createHostedServer } from '../scripts/lib/hosted-server.mjs';
import { REVIEWER_EMAIL } from '../scripts/lib/review-server.mjs';
import { resetRateLimits } from '../worker/rate-limit.js';

const HOST = 'rooms.example.test';
const ORIGIN = `https://${HOST}`;
const PASSWORD = 'a long test password & more';

async function startSite(t) {
  resetRateLimits();
  const { sqlite, DB } = openDatabase(':memory:');
  const server = createHostedServer(
    { DB, DEMO_MODE: '1', INITIAL_STAFF_EMAIL: REVIEWER_EMAIL }, { host: HOST, password: PASSWORD });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    sqlite.close();
  });
  const request = (method, path, headers = {}, body = undefined) => new Promise((resolve, reject) => {
    const outgoing = http.request({
      host: '127.0.0.1', port: server.address().port, agent: false, method, path, headers: { host: HOST, ...headers }
    }, async incoming => {
      let text = '';
      for await (const chunk of incoming) text += chunk;
      resolve({ status: incoming.statusCode, headers: incoming.headers, text });
    });
    outgoing.once('error', reject);
    outgoing.end(body);
  });
  const enter = (password, path = '/password?next=/') =>
    request('POST', path, {}, new URLSearchParams({ password }).toString());
  return { request, enter };
}

const cookieOf = response => response.headers['set-cookie'][0].split(';')[0];

test('nothing is served without the password', async t => {
  const { request } = await startSite(t);
  for (const path of ['/', '/staff', '/password']) {
    const page = await request('GET', path);
    assert.equal(page.status, 401, path);
    assert.match(page.text, /type="password"/);
  }
  for (const path of ['/api/session', '/api/staff', '/assets/app.js', '/service-worker.js', '/healthz/../api/staff', '//evil.test/', '/x']) {
    const response = await request('GET', path);
    assert.ok([401, 403].includes(response.status), path);
  }
  const signIn = await request('POST', '/api/demo-login', { origin: ORIGIN, 'content-type': 'application/json' }, '{"role":"staff"}');
  assert.equal(signIn.status, 401);
});

test('a wrong password or a forged cookie is refused', async t => {
  const { request, enter } = await startSite(t);
  for (const password of ['', 'wrong', `${PASSWORD} `, PASSWORD.toUpperCase()]) {
    const response = await enter(password);
    assert.equal(response.status, 401);
    assert.equal(response.headers['set-cookie'], undefined);
  }
  for (const value of ['', '1', PASSWORD, 'a'.repeat(64)]) {
    assert.equal((await request('GET', '/', { cookie: `__Host-site-access=${value}` })).status, 401);
  }
});

test('the password opens the site, where the test accounts work', async t => {
  const { request, enter } = await startSite(t);
  const entered = await enter(PASSWORD, '/password?next=/staff');
  assert.equal(entered.status, 303);
  assert.equal(entered.headers.location, '/staff');
  assert.match(entered.headers['set-cookie'][0], /; Secure; HttpOnly; SameSite=Lax$/);
  assert.ok(!entered.headers['set-cookie'][0].includes(PASSWORD));

  const cookie = cookieOf(entered);
  assert.match((await request('GET', '/', { cookie })).text, /data-demo="true"/);
  const json = { cookie, origin: ORIGIN, 'content-type': 'application/json' };
  const signedIn = await request('POST', '/api/demo-login', json, '{"role":"staff"}');
  assert.match(signedIn.headers['set-cookie'][0], /^__Host-reservation42=.*Secure/);
  const both = { cookie: `${cookie}; ${cookieOf(signedIn)}`, 'x-room-portal': 'staff' };
  assert.equal((await request('GET', '/api/staff', both)).status, 200);
  assert.equal((await request('POST', '/api/demo-login', { ...json, origin: 'https://evil.test' }, '{"role":"staff"}')).status, 403);
});

test('after the password, only a page of the site can follow', async t => {
  const { enter } = await startSite(t);
  for (const next of ['https://evil.test', '//evil.test', '/api/staff']) {
    assert.equal((await enter(PASSWORD, `/password?next=${encodeURIComponent(next)}`)).headers.location, '/');
  }
});

test('guessing the password is slowed down', async t => {
  const { enter } = await startSite(t);
  for (let i = 0; i < 20; i++) await enter('guess');
  assert.equal((await enter(PASSWORD)).status, 429);
});

test('the health check works from any host name, other pages only on the site address', async t => {
  const { request } = await startSite(t);
  const headers = { host: 'healthcheck.railway.app' };
  const health = await request('GET', '/healthz', headers);
  assert.deepEqual([health.status, health.text], [200, 'ok']);
  assert.equal((await request('GET', '/', headers)).status, 403);
});

test('the site does not start without its settings', () => {
  const start = settings => spawnSync(process.execPath, ['scripts/hosted-server.mjs'], {
    env: { PATH: process.env.PATH, PORT: '1', SITE_HOST: HOST, DATA_DIR: '/nowhere', SITE_PASSWORD: PASSWORD, ...settings },
    encoding: 'utf8', timeout: 10_000
  });
  for (const [name, value] of [['SITE_PASSWORD', ''], ['SITE_PASSWORD', 'short'], ['SITE_HOST', ''], ['DATA_DIR', ''], ['PORT', '']]) {
    const { status, stderr } = start({ [name]: value });
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(`- ${name} `));
  }
});

test('one backup is kept for each of the last seven days', t => {
  const folder = mkdtempSync(join(tmpdir(), 'reservations-backups-'));
  const { sqlite } = openDatabase(':memory:');
  t.after(() => {
    sqlite.close();
    rmSync(folder, { recursive: true });
  });
  for (let day = 1; day <= 9; day++) {
    const date = new Date(Date.UTC(2026, 5, day));
    backUpDaily(sqlite, folder, date);
    backUpDaily(sqlite, folder, date);
  }
  const names = readdirSync(folder).sort();
  assert.equal(names.length, 7);
  assert.equal(names[0], '2026-06-03.sqlite');
  const copy = openDatabase(join(folder, names[0]));
  assert.equal(copy.sqlite.prepare('SELECT COUNT(*) AS count FROM profiles').get().count, 0);
  copy.sqlite.close();
});
