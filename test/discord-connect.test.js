// Booking from Discord on the real site, where a 42 account must be connected first.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MEMBER, createDiscordSite } from './discord-helpers.js';
import { TODAY, TOMORROW, countRows, setCampusTime } from './helpers.js';
import { INTRA_ENV, STAFF, STUDENT, signIn } from './intra42-helpers.js';

const OTHER_MEMBER = { ...MEMBER, user: { id: '222222222222222222' } };
const OTHER_STUDENT = { ...STUDENT, id: 43, login: 'otherlogin' };
const BOOKING = ['4:00pm -> 5:00pm', '1hr', TOMORROW];

async function createRealSite(t) {
  const site = createDiscordSite(t, INTRA_ENV);
  const answerDiscord = globalThis.fetch;
  const signInAs = async (user, portal) => {
    const { headers } = await signIn(t, site, user, portal);
    t.mock.method(globalThis, 'fetch', answerDiscord);
    return headers;
  };
  const getCode = async headers => (await (await site.post('/api/discord-code', headers, {})).json()).code;
  const connect = (code, extra) =>
    site.command('room-connect', { data: { name: 'room-connect', options: [{ name: 'code', value: code }] }, ...extra });
  return { ...site, signInAs, getCode, connect };
}

test('nobody can book from Discord without connecting a 42 account', async t => {
  const site = await createRealSite(t);
  for (const reply of [
    await site.command('reserve'), await site.command('room-cancel'),
    await site.reserve(BOOKING), await site.reserve(['samplelogin', ...BOOKING])
  ]) {
    assert.match(reply.content, /Only 1337 students can book.*https:\/\/rooms\.test/);
  }
  assert.equal(countRows(site, 'reservations'), 0);
  assert.equal(countRows(site, 'profiles'), 0);
});

test('a connected student books as their real login, on the same account as the site', async t => {
  const site = await createRealSite(t);
  const headers = await site.signInAs(STUDENT);
  const code = await site.getCode(headers);
  assert.match((await site.connect(` ${code.toLowerCase()} `)).content, /Connected as samplelogin/);
  assert.match((await site.reserve(BOOKING)).content, /^Reserved/);

  const { rows } = await (await site.get('/api/mine', headers)).json();
  assert.equal(rows.length, 1);
  const staff = await site.signInAs(STAFF, 'staff');
  const records = await (await site.get('/api/staff', staff)).json();
  assert.equal(records.rows[0].login, 'samplelogin');
  assert.match((await site.command('room-cancel')).content, /^Cancelled/);
});

test('a connected student cannot book under another login', async t => {
  const site = await createRealSite(t);
  await site.connect(await site.getCode(await site.signInAs(STUDENT)));
  assert.match((await site.reserve(['otherlogin', ...BOOKING])).content, /only book as samplelogin/);
  assert.match((await site.reserve(['samplelogin', ...BOOKING])).content, /^Reserved/);
});

test('a code works once, expires, and is replaced by a newer one', async t => {
  const site = await createRealSite(t);
  const headers = await site.signInAs(STUDENT);
  const used = await site.getCode(headers);
  await site.connect(used);
  assert.match((await site.connect(used, { member: OTHER_MEMBER })).content, /wrong or has expired/);
  assert.match((await site.reserve(BOOKING, { member: OTHER_MEMBER })).content, /connect your 42 account/);

  const replaced = await site.getCode(headers);
  const late = await site.getCode(headers);
  assert.match((await site.connect(replaced)).content, /wrong or has expired/);
  setCampusTime(t, TODAY, 12 * 60 + 10);
  assert.match((await site.connect(late)).content, /wrong or has expired/);
});

test('wrong codes of any kind are refused', async t => {
  const site = await createRealSite(t);
  await site.getCode(await site.signInAs(STUDENT));
  for (const code of [undefined, '', 'AAAAAAAA', "' OR 1=1 --", { a: 1 }, 'A'.repeat(5000)]) {
    assert.match((await site.connect(code)).content, /wrong or has expired/);
  }
  assert.equal(countRows(site, 'discord_links'), 0);
});

test('guessing codes is slowed down', async t => {
  const site = await createRealSite(t);
  for (let i = 0; i < 10; i++) await site.connect('AAAAAAAA');
  assert.match((await site.connect('AAAAAAAA')).content, /Too many requests/);
});

test('connecting another Discord account disconnects the first one', async t => {
  const site = await createRealSite(t);
  const headers = await site.signInAs(STUDENT);
  await site.connect(await site.getCode(headers));
  await site.connect(await site.getCode(headers), { member: OTHER_MEMBER });
  assert.match((await site.reserve(BOOKING)).content, /connect your 42 account/);
  assert.match((await site.reserve(BOOKING, { member: OTHER_MEMBER })).content, /^Reserved/);
});

test('one student cannot cancel the booking of another', async t => {
  const site = await createRealSite(t);
  await site.connect(await site.getCode(await site.signInAs(STUDENT)));
  await site.connect(await site.getCode(await site.signInAs(OTHER_STUDENT)), { member: OTHER_MEMBER });
  await site.reserve(BOOKING);
  assert.match((await site.command('room-cancel', { member: OTHER_MEMBER })).content, /no upcoming reservation/);
});

test('a connection ends after 90 days or when the account is no longer approved', async t => {
  const site = await createRealSite(t);
  await site.connect(await site.getCode(await site.signInAs(STUDENT)));
  site.sqlite.exec('UPDATE profiles SET approved = 0');
  assert.match((await site.command('room-cancel')).content, /connect your 42 account/);
  site.sqlite.exec('UPDATE profiles SET approved = 1');
  assert.match((await site.command('room-cancel')).content, /no upcoming/);
  setCampusTime(t, '2026-09-14', 0);
  assert.match((await site.command('room-cancel')).content, /connect your 42 account/);
});

test('only a signed-in student gets a code, and only on the site itself', async t => {
  const site = await createRealSite(t);
  assert.equal((await site.post('/api/discord-code', {}, {})).status, 401);
  assert.equal((await site.post('/api/discord-code', await site.signInAs(STAFF, 'staff'), {})).status, 403);
  const student = await site.signInAs(STUDENT);
  assert.equal((await site.post('/api/discord-code', { ...student, origin: 'https://evil.test' }, {})).status, 403);
  assert.equal((await site.get('/api/discord-code', student)).status, 404);
});

test('neither the code nor the Discord ID is stored in readable form', async t => {
  const site = await createRealSite(t);
  const headers = await site.signInAs(STUDENT);
  const code = await site.getCode(headers);
  const dump = () => JSON.stringify(['discord_links', 'discord_link_codes']
    .map(table => site.sqlite.prepare(`SELECT * FROM ${table}`).all()));
  assert.ok(!dump().includes(code));
  await site.connect(code);
  assert.ok(!dump().includes(MEMBER.user.id));
});

test('a real site without 42 sign-in takes no Discord bookings', async t => {
  const site = createDiscordSite(t, {});
  assert.match((await site.reserve(['samplelogin', ...BOOKING])).content, /not available yet/);
  assert.equal(countRows(site, 'reservations'), 0);
});
