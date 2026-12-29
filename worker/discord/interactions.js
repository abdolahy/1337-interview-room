// Slash commands and the reservation form. They arrive either as signed requests to
// a public address, or through the bot connection in scripts/lib/discord-bot.mjs.

import { campusNow, formatMinute } from '../../shared/time.js';
import { cancelBooking, queries } from '../bookings.js';
import { fromHex } from '../bytes.js';
import { fail, json, readText } from '../http.js';
import { isRateLimited } from '../rate-limit.js';
import { connect, connectInstructions, findOwner } from './accounts.js';
import { isAllowedPlace, isDiscordId, isEndpointEnabled, MAX_PER_MINUTE } from './config.js';
import { CONNECTED_EXAMPLE, REQUEST_EXAMPLE } from './request-parser.js';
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
  if (interaction.type === COMMAND && name === 'room-connect') {
    return reply(await connect(env, discordId, interaction.data.options?.[0]?.value));
  }

  const owner = await findOwner(env, discordId);
  if (!owner) return reply(connectInstructions(env));
  if (interaction.type === COMMAND && name === 'reserve') return showForm(owner);

  const context = {
    env, interaction, discordId,
    ...queries(env),
    uid: owner.uid,
    now: campusNow(),
    timestamp: new Date().toISOString()
  };
  if (interaction.type === MODAL_SUBMIT && interaction.data?.custom_id === FORM_ID) return reserve(context);
  if (interaction.type === COMMAND && name === 'room-cancel') return cancelLast(context);
  return reply('Unknown reservation command.');
}

/** A connected student does not type a login. */
function showForm({ login }) {
  return {
    type: RESPOND_MODAL,
    data: {
      custom_id: FORM_ID,
      title: 'Reserve the interview room',
      components: [{
        type: ACTION_ROW,
        components: [{
          type: TEXT_INPUT,
          custom_id: 'request',
          label: login ? 'Time range / duration / date' : 'Login / time range / duration / date',
          style: PARAGRAPH_STYLE,
          required: true,
          max_length: MAX_REQUEST_LENGTH,
          placeholder: login ? CONNECTED_EXAMPLE : REQUEST_EXAMPLE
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
    return reply('Please submit the required reservation format.');
  }
  return reply(await reserveFromText(env, { discordId, requestId: interaction.id, text }));
}

/** Cancels the caller's most recently made reservation that has not started. */
async function cancelLast({ uid, first, run, now, timestamp }) {
  const last = await first(
    `SELECT id, day, start, end FROM reservations
     WHERE uid = ? AND cancelled_at IS NULL AND (day > ? OR (day = ? AND start > ?))
     ORDER BY created_at DESC LIMIT 1`,
    uid, now.day, now.day, now.minute
  );
  if (!last) return reply('You have no upcoming reservation.');
  const cancelled = await cancelBooking(run, { id: last.id, cancelledBy: uid, cancelledAt: timestamp });
  return reply(cancelled
    ? `Cancelled your reservation on ${last.day}, ${formatMinute(last.start)}–${formatMinute(last.end)}.`
    : 'That reservation was already cancelled.');
}
