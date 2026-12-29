// Attempts to break or abuse the site.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleEvent } from '../scripts/lib/discord-bot.mjs';
import { toCsv } from '../web/records-data.js';
import { createDiscordSite } from './discord-helpers.js';
import {
  ORIGIN, TODAY, TOMORROW,
  addProfile, addReservation, countRows, createDemoSite, createSite, DEMO_ENV, platformHeaders, setCampusTime
} from './helpers.js';
import { shiftDay } from '../shared/time.js';

const student = platformHeaders('student');
const staff = platformHeaders('staff');
const SQL = ["' OR '1'='1", "'; DROP TABLE reservations; --", '" OR ""="', "x' UNION SELECT * FROM profiles --"];

function createBusySite(t) {
  const site = createSite(t);
  addProfile(site, { uid: 'staff', role: 'staff' });
  addProfile(site, { uid: 'student' });
  addProfile(site, { uid: 'other' });
  addReservation(site, { id: 'theirs', uid: 'other', day: TOMORROW, start: 600, end: 645 });
  const book = (changes, who = student) =>
    site.post('/api/book', who, { day: TOMORROW, start: 690, end: 720, agree: true, ...changes });
  return { ...site, book };
}

test('SQL in any field changes and reveals nothing', async t => {
  const site = createBusySite(t);
  for (const text of SQL) {
    assert.equal((await site.get(`/api/calendar?from=${encodeURIComponent(text)}`, student)).status, 400);
    assert.equal((await site.post('/api/cancel', student, { id: text })).status, 404);
    for (const field of ['day', 'start', 'end']) {
      assert.equal((await site.book({ [field]: text })).status, 400);
    }
    assert.equal((await site.get('/api/session', platformHeaders(text))).status, 200);
    assert.equal((await site.get('/api/staff', platformHeaders(text))).status, 403);
  }
  assert.equal(countRows(site, 'reservations'), 1);
  assert.equal(countRows(site, 'profiles'), 3);
});

test('values of the wrong type are refused, never a server error', async t => {
  const site = createBusySite(t);
  const values = [null, true, [], [TOMORROW], {}, { toString: 'x' }, 1e308, -15, 7.5, '', '600'];
  for (const value of values) {
    for (const field of ['day', 'start', 'end']) {
      assert.equal((await site.book({ [field]: value })).status, 400, `${field}: ${JSON.stringify(value)}`);
    }
    const { status } = await site.post('/api/cancel', staff, { id: value });
    assert.ok([400, 404].includes(status), `id: ${JSON.stringify(value)}`);
  }
  assert.equal((await site.post('/api/book', student, '{"__proto__":{"agree":true},"day":"x"}')).status, 400);
});

test('extra fields cannot book for someone else or change the role', async t => {
  const site = createBusySite(t);
  const { id } = await (await site.book({ uid: 'other', role: 'staff', id: 'chosen' })).json();
  const saved = site.sqlite.prepare('SELECT uid FROM reservations WHERE id = ?').get(id);
  assert.equal(saved.uid, 'student');
  assert.notEqual(id, 'chosen');
  assert.equal((await site.get('/api/staff', student)).status, 403);
});

test('a student sees no login or booking ID of anyone else on any page', async t => {
  const site = createBusySite(t);
  for (const path of ['/api/session', `/api/calendar?from=${TODAY}`, '/api/mine']) {
    assert.doesNotMatch(await (await site.get(path, student)).text(), /other|theirs/, path);
  }
});

test('sign-in headers count only where the host is trusted to set them', async t => {
  const site = createSite(t, { TRUST_PLATFORM_SIGN_IN: '' });
  addProfile(site, { uid: 'staff', role: 'staff' });
  assert.equal((await site.get('/api/staff', staff)).status, 401);

  const demo = createSite(t, { ...DEMO_ENV, TRUST_PLATFORM_SIGN_IN: '' });
  const owner = platformHeaders('owner', DEMO_ENV.INITIAL_STAFF_EMAIL);
  assert.equal((await demo.post('/api/demo-login', owner, { role: 'staff' })).status, 403);
});

test('a platform identity cannot pass for a 42, demo or Discord account', async t => {
  const site = createSite(t);
  for (const uid of ['intra42:44', 'demo:staff', 'discord:abc']) {
    addProfile(site, { uid, role: 'staff' });
    const headers = { ...platformHeaders(uid), 'x-room-portal': 'staff' };
    assert.equal((await site.get('/api/staff', headers)).status, 401, uid);
  }
});

test('forged and malformed session cookies are ignored', async t => {
  const site = await createDemoSite(t);
  for (const token of ['', 'a'.repeat(64), "' OR 1=1 --", '%00', 'a'.repeat(5000)]) {
    const headers = { ...site.staff, cookie: `__Host-reservation42=${token}` };
    assert.equal((await site.get('/api/staff', headers)).status, 401);
  }
});

test('an oversized body is refused, with or without a declared length', async t => {
  const site = createBusySite(t);
  const large = JSON.stringify({ day: TOMORROW, padding: 'x'.repeat(20_000) });
  assert.equal((await site.post('/api/book', student, large)).status, 400);
  const response = await site.send('/api/book', {
    method: 'POST', duplex: 'half', body: new Blob([large]).stream(),
    headers: { ...student, origin: ORIGIN, 'content-type': 'application/json' }
  });
  assert.equal(response.status, 400);
});

test('a flood from one account is slowed down without affecting others', async t => {
  const site = createBusySite(t);
  const responses = await Promise.all(Array.from({ length: 320 }, () => site.get('/api/session', student)));
  assert.equal(responses.filter(({ status }) => status === 429).length, 20);
  assert.equal((await site.get('/api/session', staff)).status, 200);
  setCampusTime(t, TODAY, 12 * 60 + 1);
  assert.equal((await site.get('/api/session', student)).status, 200);
});

test('one student can hold at most 20 upcoming bookings, even when sent at once', async t => {
  const site = createBusySite(t);
  const requests = Array.from({ length: 25 }, (_, i) => site.book({ day: shiftDay(TOMORROW, i + 1) }));
  const statuses = (await Promise.all(requests)).map(({ status }) => status);
  assert.equal(statuses.filter(status => status === 200).length, 20);
  assert.equal(statuses.filter(status => status === 429).length, 5);
  assert.equal((await site.book({}, platformHeaders('other'))).status, 200);
});

test('booking and cancelling in a loop stops after 30 bookings in an hour', async t => {
  const site = createBusySite(t);
  for (let i = 0; i < 30; i++) {
    const { id } = await (await site.book()).json();
    assert.equal((await site.post('/api/cancel', student, { id })).status, 200);
  }
  assert.equal((await site.book()).status, 429);
  setCampusTime(t, TODAY, 13 * 60 + 1);
  assert.equal((await site.book()).status, 200);
});

test('bookings are limited to one year ahead', async t => {
  const site = createBusySite(t);
  assert.equal((await site.book({ day: shiftDay(TODAY, 365) })).status, 200);
  assert.equal((await site.book({ day: shiftDay(TODAY, 366) })).status, 400);
  assert.equal((await site.book({ day: '9999-12-31' })).status, 400);
});

test('the website and Discord cannot take the same time at the same moment', async t => {
  const site = createDiscordSite(t);
  const response = await site.post('/api/demo-login', platformHeaders('owner', DEMO_ENV.INITIAL_STAFF_EMAIL), { role: 'student' });
  const headers = {
    ...platformHeaders('owner', DEMO_ENV.INITIAL_STAFF_EMAIL),
    cookie: response.headers.getSetCookie()[0].split(';')[0]
  };
  await Promise.all([
    site.reserve(['studentlogin', '4pm -> 5pm', '1hr', TOMORROW]),
    site.post('/api/book', headers, { day: TOMORROW, start: 16 * 60 + 30, end: 17 * 60, agree: true })
  ]);
  assert.equal(countRows(site, 'demo_reservations'), 1);
});

test('SQL, scripts and formulas in a Discord login are refused', async t => {
  const site = createDiscordSite(t);
  for (const login of [...SQL, '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '=SUM(1)', '@everyone']) {
    const { content } = await site.reserve([login, '4pm -> 5pm', '1hr', TOMORROW]);
    assert.match(content, /like an Intra login/, login);
  }
  assert.equal(countRows(site, 'profiles'), 0);
});

test('a flood of Discord messages gets at most ten answers a minute', async t => {
  const site = createSite(t, { ...DEMO_ENV, DISCORD_BOT_TOKEN: 'fake', DISCORD_DATA_KEY: 'a'.repeat(64) });
  const { mock } = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  for (let i = 0; i < 30; i++) {
    await handleEvent(site.env, 'MESSAGE_CREATE', {
      id: String(300000000000000000n + BigInt(i)), channel_id: '5',
      author: { id: '111111111111111111' }, content: 'hello'
    }, '999999999999999999');
  }
  assert.equal(mock.callCount(), 10);
});

test('a formula hidden behind spaces stays text in the CSV', () => {
  const csv = toCsv(['=1+1', ' =1+1', '\t=1+1', '\n@SUM(1)', '+1', '-1'].map(login => ({ login, day: '', start: 0, end: 0 })));
  assert.equal(csv.match(/^"'/gm).length, 6);
});

test('a failing database gives a plain error without details', async t => {
  const site = createBusySite(t);
  t.mock.method(console, 'error', () => {});
  site.env.DB = { prepare() { throw new Error('secret detail'); } };
  const response = await site.get('/api/session', student);
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /secret/);
});

test('pages cannot be framed or send forms elsewhere', async t => {
  const policy = (await createSite(t).get('/')).headers.get('content-security-policy');
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /form-action 'self'/);
});
