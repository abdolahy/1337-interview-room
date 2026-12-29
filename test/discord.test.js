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
  const { id } = site.sqlite.prepare("SELECT id FROM demo_reservations WHERE uid <> 'web'").get();
  await site.command('room-cancel', id);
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

test('only the owner can cancel, which also removes the reminder', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  const { id } = findBooking(site);
  const byStranger = await site.command('room-cancel', id, { member: STRANGER });
  assert.match(byStranger.content, /No active reservation/);

  assert.match((await site.command('room-cancel', id)).content, /^Reservation cancelled/);
  assert.ok(findBooking(site).cancelled_at);
  assert.equal(countRows(site, 'demo_discord_reminders'), 0);
});

test('a reservation that has started can no longer be cancelled', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  setCampusTime(t, TOMORROW, 16 * 60);
  const reply = await site.command('room-cancel', findBooking(site).id);
  assert.match(reply.content, /only be cancelled before it starts/);
});

test('the reminder command restores a missing reminder', async t => {
  const site = createDiscordSite(t);
  await site.reserve(request(TOMORROW));
  site.sqlite.exec('DELETE FROM demo_discord_reminders');
  assert.match((await site.command('room-reminder', findBooking(site).id)).content, /^Reminder enabled/);
  assert.equal(countRows(site, 'demo_discord_reminders'), 1);
});
