// Slash commands and the reservation form. They arrive either as signed requests to
// a public address, or through the bot connection in scripts/lib/discord-bot.mjs.

import { hasStarted, isCancellable } from '../../shared/rules.js';
import { campusNow } from '../../shared/time.js';
import { cancelBooking, queries } from '../bookings.js';
import { fromHex } from '../bytes.js';
import { fail, json, readText } from '../http.js';
import { isRateLimited } from '../rate-limit.js';
import { areRemindersEnabled, isAllowedPlace, isDiscordId, isEndpointEnabled, MAX_PER_MINUTE } from './config.js';
import { encryptRecipient, ownerUid } from './privacy.js';
import { REQUEST_EXAMPLE } from './request-parser.js';
import { reserveFromText } from './reserve.js';

// Discord's numeric interaction, response and component types.
const PING = 1;
const COMMAND = 2;
const MODAL_SUBMIT = 5;
const RESPOND_PONG = 1;
const RESPOND_MESSAGE = 4;
const RESPOND_MODAL = 9;
const ACTION_ROW = 1;
const TEXT_INPUT = 4;
const PARAGRAPH_STYLE = 2;
const EPHEMERAL = 64;

const FORM_ID = 'room-reservation-v1';
const MAX_REQUEST_LENGTH = 300;
const MAX_BODY_BYTES = 32000;
const MAX_SIGNATURE_AGE_SECONDS = 300;

/** A reply only the person who used the command can see. */
const reply = content => ({
  type: RESPOND_MESSAGE,
  data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } }
});

export async function handleInteraction(req, env) {
  if (!isEndpointEnabled(env) || req.method !== 'POST') {
    return fail('Discord integration unavailable.', 404);
  }
  const signature = fromHex(req.headers.get('x-signature-ed25519'));
  const sentAt = req.headers.get('x-signature-timestamp') || '';
  const isRecent = /^\d{10}$/.test(sentAt)
    && Math.abs(Date.now() / 1000 - Number(sentAt)) <= MAX_SIGNATURE_AGE_SECONDS;
  if (signature?.length !== 64 || !isRecent) return fail('Invalid signature', 401);

  const raw = await readText(req, MAX_BODY_BYTES);
  if (raw === null) return fail('Request too large', 413);
  if (!await isSignedByDiscord(env, signature, sentAt + raw)) return fail('Invalid signature', 401);

  try {
    return json(await answerInteraction(env, JSON.parse(raw)));
  } catch {
    return fail('Invalid request', 400);
  }
}

/** Discord's response object for an interaction whose sender is already verified. */
export async function answerInteraction(env, interaction) {
  try {
    return await route(env, interaction);
  } catch {
    return reply('The reservation service could not complete your request. Please try again or contact Bocal.');
  }
}

async function isSignedByDiscord(env, signature, message) {
  try {
    const key = await crypto.subtle.importKey('raw', fromHex(env.DISCORD_PUBLIC_KEY), 'Ed25519', false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, signature, new TextEncoder().encode(message));
  } catch {
    return false;
  }
}

async function route(env, interaction) {
  if (interaction.type === PING) return { type: RESPOND_PONG };
  // Discord sends `member` in a server and `user` in a direct message.
  const discordId = (interaction.member?.user ?? interaction.user)?.id;
  if (!isDiscordId(discordId) || !isAllowedPlace(env, {
    guildId: interaction.guild_id,
    channelId: interaction.channel_id,
    roles: interaction.member?.roles
  })) {
    return reply('Use the designated reservation channel with the approved student role.');
  }

  if (isRateLimited(`discord:${discordId}`, MAX_PER_MINUTE)) return reply('Too many requests. Wait a minute and try again.');

  const name = interaction.data?.name;
  if (interaction.type === COMMAND && name === 'reserve') return showForm();

  const context = {
    env, interaction, discordId,
    ...queries(env),
    uid: await ownerUid(env, discordId),
    now: campusNow(),
    timestamp: new Date().toISOString()
  };
  if (interaction.type === MODAL_SUBMIT && interaction.data?.custom_id === FORM_ID) return reserve(context);
  if (interaction.type === COMMAND && name === 'room-cancel') return withOwnBooking(context, cancel);
  if (interaction.type === COMMAND && name === 'room-reminder') return withOwnBooking(context, enableReminder);
  return reply('Unknown reservation command.');
}

function showForm() {
  return {
    type: RESPOND_MODAL,
    data: {
      custom_id: FORM_ID,
      title: 'Reserve room · private DM reminder',
      components: [{
        type: ACTION_ROW,
        components: [{
          type: TEXT_INPUT,
          custom_id: 'request',
          label: 'Login / time range / duration / date',
          style: PARAGRAPH_STYLE,
          required: true,
          max_length: MAX_REQUEST_LENGTH,
          placeholder: REQUEST_EXAMPLE
        }]
      }]
    }
  };
}

async function reserve({ env, interaction, discordId }) {
  const text = interaction.data.components
    ?.flatMap(row => row.components || [])
    .find(field => field.custom_id === 'request')?.value;
  if (typeof text !== 'string' || text.length > MAX_REQUEST_LENGTH) {
    return reply('Please submit the required four-line reservation format.');
  }
  return reply(await reserveFromText(env, { discordId, requestId: interaction.id, text }));
}

/** Runs the command on the caller's own active booking. */
async function withOwnBooking(context, command) {
  const id = context.interaction.data.options?.find(option => option.name === 'reference')?.value;
  if (typeof id !== 'string' || !/^discord-\d{16,22}$/.test(id)) {
    return reply('Enter your reservation reference.');
  }
  const reservation = await context.first(
    'SELECT id, day, start, end, cancelled_at FROM reservations WHERE id = ? AND uid = ?',
    id, context.uid
  );
  if (!reservation || reservation.cancelled_at) return reply('No active reservation with that reference.');
  return command(context, reservation);
}

async function cancel({ uid, run, now, timestamp }, reservation) {
  if (!isCancellable(reservation, now)) {
    return reply('A reservation can only be cancelled before it starts.');
  }
  const cancelled = await cancelBooking(run, { id: reservation.id, cancelledBy: uid, cancelledAt: timestamp });
  return reply(cancelled ? 'Reservation cancelled.' : 'Reservation cannot be cancelled.');
}

async function enableReminder({ env, discordId, run, now }, reservation) {
  if (hasStarted(reservation, now)) return reply('Your interview has already started.');
  if (!areRemindersEnabled(env)) return reply('Private reminders are not enabled yet.');
  await run(
    `INSERT INTO discord_reminders(booking_id, recipient, day, start) VALUES (?, ?, ?, ?)
     ON CONFLICT(booking_id) DO UPDATE SET recipient = excluded.recipient`,
    reservation.id, await encryptRecipient(env, discordId), reservation.day, reservation.start
  );
  return reply('Reminder enabled. Your encrypted Discord delivery ID is kept only until the reminder is sent, missed, or cancelled. You will receive a DM approximately one hour before the interview.');
}
