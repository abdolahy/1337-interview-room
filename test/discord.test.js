import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MEMBER, createDiscordSite } from './discord-helpers.js';
import {
  TODAY, TOMORROW, addProfile, addReservation, countRows, setCampusTime
} from './helpers.js';

const STRANGER = { ...MEMBER, user: { id: '222222222222222222' } };

const request = (day, { login = 'studentlogin', range = '4:00pm -> 5:00pm', duration = '1hr' } = {}) =>
  ['hello <@123>', login, range, duration, day];

const findBooking = site => site.sqlite.prepare('SELECT * FROM demo_reservations').get();

test('only requests signed by Discord are accepted', async t => {
  const site = createDiscordSite(t);
  assert.equal((await site.interact({ type: 1 }, { signature: 'a'.repeat(128) })).status, 401);
  assert.deepEqual(await (await site.interact({ type: 1 })).json(), { type: 1 });
});

test('an old signed request cannot be replayed', async t => {
  const site = createDiscordSite(t);
  const sentAt = String(Math.floor(Date.now() / 1000) - 301);
  assert.equal((await site.interact({ type: 1 }, { sentAt })).status, 401);
});

test('the endpoint does not exist unless Discord is enabled', async t => {
  const site = createDiscordSite(t, { DISCORD_ENABLED: '' });
  assert.equal((await site.interact({ type: 1 })).status, 404);
});

test('the reserve command opens the reservation form', async t => {
  const site = createDiscordSite(t);
  const response = await site.interact({ type: 2, data: { name: 'reserve' } });
  assert.equal((await response.json()).type, 9);
});

test('commands need the approved role, server and channel', async t => {
  const site = createDiscordSite(t);
  const wrongPlaces = [
    { member: { ...MEMBER, roles: [] } }, { guild_id: 'elsewhere' }, { channel_id: 'elsewhere' }
  ];
  for (const place of wrongPlaces) {
    assert.match((await site.reserve(request(TOMORROW), place)).content, /approved student role/);
  }
  assert.equal(countRows(site, 'demo_reservations'), 0);
});

test('a reservation gets a private confirmation and is stored', async t => {
  const site = createDiscordSite(t);
  const reply = await site.reserve(request(TOMORROW));
  assert.equal(reply.flags, 64);
  assert.match(reply.content, /^Reserved: 2026-06-16 16:00–17:00/);
  assert.equal(countRows(site, 'demo_reservations'), 1);
  assert.equal(countRows(site, 'reservations'), 0);
});

test('Discord applies the advance-notice and duration rules', async t => {
  const site = createDiscordSite(t);
  assert.match((await site.reserve(request(TODAY))).content, /at least one calendar day/);
  const mismatch = await site.reserve(request(TOMORROW, { duration: '30 min' }));
  assert.match(mismatch.content, /duration/);
});

test('an overlapping reservation is rejected', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  assert.match((await site.reserve(request(TOMORROW))).content, /unavailable/);
});

test('website and Discord bookings share one calendar', async t => {
  const site = createDiscordSite(t);
  addProfile(site, { uid: 'web' });
  addReservation(site, { id: 'web', uid: 'web', day: TOMORROW, start: 16 * 60, end: 17 * 60 });
  assert.match((await site.reserve(request(TOMORROW))).content, /unavailable/);
});

test('a submission that Discord delivers twice is booked once', async t => {
  const site = createDiscordSite(t);
  const id = '333333333333333333';
  await site.reserve(request(TOMORROW), { id });
  assert.match((await site.reserve(request(TOMORROW), { id })).content, /^Reserved/);
  assert.equal(countRows(site, 'demo_reservations'), 1);
});

test('a wrong login can be corrected after cancelling, or when nothing was booked', async t => {
  const site = createDiscordSite(t);
  addProfile(site, { uid: 'web' });
  addReservation(site, { id: 'web', uid: 'web', day: TOMORROW, start: 13 * 60, end: 14 * 60 });
  const taken = await site.reserve(request(TOMORROW, { login: 'typo', range: '1pm -> 2pm' }));
  assert.match(taken.content, /unavailable/);

  assert.match((await site.reserve(request(TOMORROW))).content, /^Reserved/);
  await site.command('room-cancel');
  assert.match((await site.reserve(request(TOMORROW, { login: 'rightlogin' }))).content, /^Reserved/);
  assert.equal(site.sqlite.prepare("SELECT intra_login FROM profiles WHERE uid <> 'web'").get().intra_login, 'rightlogin');
});

test('the login from the example cannot be booked by mistake', async t => {
  const site = createDiscordSite(t);
  assert.match((await site.reserve(request(TOMORROW, { login: 'yourlogin' }))).content, /Replace "yourlogin"/);
  assert.equal(countRows(site, 'profiles'), 0);
});

test('a Discord account with a reservation keeps its login', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  const reply = await site.reserve(request(TOMORROW, { login: 'someoneelse', range: '1pm -> 2pm' }));
  assert.match(reply.content, /can only book as "studentlogin"/);
});

test('no readable Discord ID is stored', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  assert.equal(countRows(site, 'demo_discord_reminders'), 1);
  for (const table of ['profiles', 'demo_reservations', 'demo_discord_reminders']) {
    const rows = JSON.stringify(site.sqlite.prepare(`SELECT * FROM ${table}`).all());
    assert.ok(!rows.includes(MEMBER.user.id), table);
  }
});

test('cancelling needs no reference and removes the reminder', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  const byStranger = await site.command('room-cancel', { member: STRANGER });
  assert.match(byStranger.content, /no upcoming reservation/);
  assert.equal(findBooking(site).cancelled_at, null);

  const reply = await site.command('room-cancel');
  assert.equal(reply.content, 'Cancelled your reservation on 2026-06-16, 16:00–17:00.');
  assert.ok(findBooking(site).cancelled_at);
  assert.equal(countRows(site, 'demo_discord_reminders'), 0);
  assert.match((await site.command('room-cancel')).content, /no upcoming reservation/);
});

test('cancelling takes the reservation made last, not the latest day', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request('2026-06-20'));
  setCampusTime(t, TODAY, 13 * 60);
  await site.reserve(request(TOMORROW));
  assert.match((await site.command('room-cancel')).content, /2026-06-16/);
  assert.match((await site.command('room-cancel')).content, /2026-06-20/);
});

test('a reservation that has started can no longer be cancelled', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  setCampusTime(t, TOMORROW, 16 * 60);
  assert.match((await site.command('room-cancel')).content, /no upcoming reservation/);
  assert.equal(findBooking(site).cancelled_at, null);
});

test('no reply contains a booking reference', async t => {
  const site = createDiscordSite(t);
  assert.doesNotMatch((await site.reserve(request(TOMORROW))).content, /reference|discord-\d/i);
});

test('the student learns whether Discord will deliver the reminder', async t => {
  const site = createDiscordSite(t);
  assert.match((await site.reserve(request(TOMORROW))).content, /will remind you by direct message 30 minutes before/);
  t.mock.method(globalThis, 'fetch', async url =>
    Response.json({ id: '444444444444444444' }, { status: url.endsWith('/messages') ? 403 : 200 }));
  const refused = await site.reserve(request('2026-06-17'));
  assert.match(refused.content, /^Reserved.*\nDiscord does not let the bot message you/);
});
