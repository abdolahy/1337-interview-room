import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleEvent } from '../scripts/lib/discord-bot.mjs';
import { DEMO_ENV, TODAY, TOMORROW, createSite } from './helpers.js';

const BOT = '999999999999999999';
const STUDENT = '111111111111111111';

/** A bot with a fake Discord that records what it is sent. */
function createBot(t, settings = {}) {
  const site = createSite(t, {
    ...DEMO_ENV, DISCORD_BOT_TOKEN: 'fake', DISCORD_DATA_KEY: 'a'.repeat(64), ...settings
  });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    sent.push({ url: String(url), body: JSON.parse(body) });
    return new Response('{}');
  });
  let id = 300000000000000000n;
  const say = async (lines, extra = {}) => {
    sent.length = 0;
    await handleEvent(site.env, 'MESSAGE_CREATE', {
      id: String(++id), channel_id: '5', author: { id: STUDENT }, mentions: [], content: lines.join('\n'), ...extra
    }, BOT);
    return sent.at(-1)?.body.content;
  };
  const bookings = () => site.sqlite.prepare('SELECT * FROM demo_reservations').all();
  return { ...site, sent, say, bookings };
}

const request = (day, range = '4:00pm -> 5:00pm', duration = '1hr') =>
  [`hello <@${BOT}>`, 'studentlogin', range, duration, day];

test('a direct message in the agreed format books the room', async t => {
  const bot = createBot(t);
  assert.match(await bot.say(request(TOMORROW)), /^Reserved: 2026-06-16 16:00–17:00/);
  assert.equal(bot.bookings().length, 1);
  assert.match(bot.sent[0].url, /\/channels\/5\/messages$/);
});

test('a date without a year means its next occurrence', async t => {
  const bot = createBot(t);
  assert.match(await bot.say(request('30 dec')), /2026-12-30/);
  assert.match(await bot.say(request('2 jan')), /2027-01-02/);
});

test('each broken rule gets its own message and books nothing', async t => {
  const bot = createBot(t);
  assert.match(await bot.say(request(TODAY)), /at least one calendar day/);
  assert.match(await bot.say(request(TOMORROW, '4:00pm -> 5:00pm', '30 min')), /duration must match/);
  assert.match(await bot.say(request(TOMORROW, '4:10pm -> 5:10pm')), /15-minute/);
  assert.match(await bot.say(['hello']), /Use four lines/);
  assert.equal(bot.bookings().length, 0);
});

test('a taken time is refused', async t => {
  const bot = createBot(t);
  await bot.say(request(TOMORROW));
  assert.match(await bot.say(request(TOMORROW)), /already reserved/);
});

test('in a server the bot answers only when it is mentioned', async t => {
  const bot = createBot(t);
  assert.equal(await bot.say(request(TOMORROW), { guild_id: '7' }), undefined);
  assert.match(await bot.say(request(TOMORROW), { guild_id: '7', mentions: [{ id: BOT }] }), /^Reserved/);
});

test('the bot ignores other bots', async t => {
  const bot = createBot(t);
  assert.equal(await bot.say(request(TOMORROW), { author: { id: BOT, bot: true } }), undefined);
});

test('booking can be limited to one server', async t => {
  const bot = createBot(t, { DISCORD_GUILD_ID: '7' });
  assert.match(await bot.say(request(TOMORROW)), /designated reservation channel/);
  assert.equal(bot.bookings().length, 0);
});

test('the reserve command works in a direct message', async t => {
  const bot = createBot(t);
  await handleEvent(bot.env, 'INTERACTION_CREATE', {
    id: '400000000000000000', token: 'reply-token', type: 2, user: { id: STUDENT }, data: { name: 'reserve' }
  }, BOT);
  assert.match(bot.sent[0].url, /\/interactions\/400000000000000000\/reply-token\/callback$/);
  assert.equal(bot.sent[0].body.type, 9);
});
