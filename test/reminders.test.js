import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encryptRecipient } from '../worker/discord/privacy.js';
import { DISCORD_ENV, createDiscordSite } from './discord-helpers.js';
import {
  TODAY, TOMORROW, addProfile, addReservation, countRows, setCampusTime
} from './helpers.js';

const STUDENT_ID = '111111111111111111';
const CHANNEL_ID = '444444444444444444';
const JOB = { authorization: `Bearer ${DISCORD_ENV.DISCORD_REMINDER_JOB_SECRET}` };

/** A live site with one reminder, where Discord's API is replaced by a mock. */
async function createReminderSite(t, { day = TODAY, start = 16 * 60, isDelivered = true } = {}) {
  const site = createDiscordSite(t, {});
  addProfile(site, { uid: 'student' });
  addReservation(site, { id: 'interview', uid: 'student', day, start, end: start + 45 });
  site.sqlite.prepare('INSERT INTO discord_reminders(booking_id, recipient, day, start) VALUES (?, ?, ?, ?)')
    .run('interview', await encryptRecipient(site.env, STUDENT_ID), day, start);

  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, { headers, body }) => {
    assert.equal(headers.authorization, 'Bot mock-token');
    const path = url.replace('https://discord.com/api/v10', '');
    if (path === '/users/@me/channels') {
      assert.equal(JSON.parse(body).recipient_id, STUDENT_ID);
      return Response.json({ id: CHANNEL_ID });
    }
    assert.equal(path, `/channels/${CHANNEL_ID}/messages`);
    sent.push(JSON.parse(body).content);
    return new Response('{}', { status: isDelivered ? 200 : 500 });
  });

  const runJob = async () =>
    assert.equal((await site.post('/discord/reminders', JOB, {})).status, 200);
  const runJobAt = minute => {
    setCampusTime(t, TODAY, minute);
    return runJob();
  };
  return { ...site, sent, runJob, runJobAt, countReminders: () => countRows(site, 'discord_reminders') };
}

test('a reminder is sent 30 minutes before, once, and then forgotten', async t => {
  const site = await createReminderSite(t);
  await site.runJobAt(15 * 60 + 30);
  assert.equal(site.sent.length, 1);
  assert.match(site.sent[0], /2026-06-15, 16:00–16:45/);
  assert.equal(site.countReminders(), 0);

  await site.runJobAt(15 * 60 + 35);
  assert.equal(site.sent.length, 1);
});

test('a reminder waits until 30 minutes before the interview', async t => {
  const site = await createReminderSite(t);
  await site.runJobAt(15 * 60 + 29);
  assert.equal(site.sent.length, 0);
  assert.equal(site.countReminders(), 1);
});

test('an interview just after midnight is announced the evening before', async t => {
  const site = await createReminderSite(t, { day: TOMORROW, start: 15 });
  await site.runJobAt(23 * 60 + 44);
  assert.equal(site.sent.length, 0);
  await site.runJobAt(23 * 60 + 45);
  assert.equal(site.sent.length, 1);
});

test('a failed reminder is retried after five minutes, at most three times', async t => {
  const site = await createReminderSite(t, { isDelivered: false });
  const sentAfter = [];
  for (const minute of [930, 934, 935, 940, 945]) {
    await site.runJobAt(minute);
    sentAfter.push(site.sent.length);
  }
  assert.deepEqual(sentAfter, [1, 1, 2, 3, 3]);
  assert.equal(site.countReminders(), 0);
});

test('overlapping runs send a reminder only once', async t => {
  const site = await createReminderSite(t);
  setCampusTime(t, TODAY, 15 * 60 + 30);
  await Promise.all([site.runJob(), site.runJob()]);
  assert.equal(site.sent.length, 1);
});

test('a missed reminder is dropped once the interview starts', async t => {
  const site = await createReminderSite(t);
  await site.runJobAt(16 * 60);
  assert.equal(site.sent.length, 0);
  assert.equal(site.countReminders(), 0);
});

test('no reminder is sent for a cancelled interview', async t => {
  const site = await createReminderSite(t);
  site.sqlite.exec("UPDATE reservations SET cancelled_at = 'noted'");
  await site.runJobAt(15 * 60 + 30);
  assert.equal(site.sent.length, 0);
  assert.equal(site.countReminders(), 0);
});

test('the reminder job needs its secret', async t => {
  const site = await createReminderSite(t);
  for (const headers of [{}, { authorization: 'Bearer wrong' }]) {
    assert.equal((await site.post('/discord/reminders', headers, {})).status, 404);
  }
  assert.equal(site.sent.length, 0);
});

test('the reminder job is off until its secret is set', async t => {
  const site = createDiscordSite(t, { DISCORD_REMINDER_JOB_SECRET: '' });
  const headers = { authorization: 'Bearer ' };
  assert.equal((await site.post('/discord/reminders', headers, {})).status, 404);
});
