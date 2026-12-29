// Handles signed slash commands only. There is no gateway connection and no access
// to the member directory or message history.

import { hasStarted, isCancellable } from '../../shared/rules.js';
import { campusNow, formatMinute } from '../../shared/time.js';
import { cancelBooking, insertBooking, queries } from '../bookings.js';
import { fromHex } from '../bytes.js';
import { fail, json } from '../http.js';
import { areRemindersEnabled, isDiscordId, isDiscordReady } from './config.js';
import { encryptRecipient, ownerUid } from './privacy.js';
import { REQUEST_EXAMPLE, parseRequest } from './request-parser.js';
import { sendStaffNotice } from './staff-notice.js';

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
const MAX_BODY_LENGTH = 32000;
const MAX_SIGNATURE_AGE_SECONDS = 300;

/** A reply only the person who used the command can see. */
const reply = content => json({
  type: RESPOND_MESSAGE,
  data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } }
});

export async function handleInteraction(req, env) {
  if (!isDiscordReady(env) || req.method !== 'POST') {
    return fail('Discord integration unavailable.', 404);
  }
  const signature = fromHex(req.headers.get('x-signature-ed25519'));
  const sentAt = req.headers.get('x-signature-timestamp') || '';
  const isRecent = /^\d{10}$/.test(sentAt)
    && Math.abs(Date.now() / 1000 - Number(sentAt)) <= MAX_SIGNATURE_AGE_SECONDS;
  if (signature?.length !== 64 || !isRecent) return fail('Invalid signature', 401);

  const raw = await req.text();
  if (raw.length > MAX_BODY_LENGTH) return fail('Request too large', 413);
  if (!await isSignedByDiscord(env, signature, sentAt + raw)) return fail('Invalid signature', 401);

  try {
    return await route(env, JSON.parse(raw));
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
  if (interaction.type === PING) return json({ type: RESPOND_PONG });
  if (!isAllowedMember(env, interaction)) {
    return reply('Use the designated reservation channel with the approved student role.');
  }

  const name = interaction.data?.name;
  if (interaction.type === COMMAND && name === 'reserve') return showForm();

  const discordId = interaction.member.user.id;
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

function isAllowedMember(env, { guild_id: guild, channel_id: channel, member }) {
  return guild === env.DISCORD_GUILD_ID
    && channel === env.DISCORD_CHANNEL_ID
    && Boolean(member?.roles?.includes(env.DISCORD_STUDENT_ROLE_ID))
    && isDiscordId(member.user?.id);
}

function showForm() {
  return json({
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
  });
}

async function reserve({ env, interaction, discordId, uid, first, run, now, timestamp }) {
  const text = interaction.data.components
    ?.flatMap(row => row.components || [])
    .find(field => field.custom_id === 'request')?.value;
  if (typeof text !== 'string' || text.length > MAX_REQUEST_LENGTH) {
    return reply('Please submit the required four-line reservation format.');
  }
  const request = parseRequest(text, now);
  if (request.error) return reply(request.error);
  if (!isDiscordId(interaction.id)) return reply('Invalid request.');

  // The first login a Discord account submits stays with it.
  await run(
    `INSERT OR IGNORE INTO profiles(uid, email, login, intra_login, role, approved, created_at)
     VALUES (?, '', ?, ?, 'student', 0, ?)`,
    uid, uid, request.login, timestamp
  );
  const owner = await first('SELECT intra_login FROM profiles WHERE uid = ?', uid);
  if (owner?.intra_login !== request.login) {
    return reply('This account already uses a different login. Ask Bocal to correct it.');
  }

  // Discord may deliver the same submission twice; the second only repeats the confirmation.
  const id = `discord-${interaction.id}`;
  const remindersEnabled = areRemindersEnabled(env);
  if (!await first('SELECT id FROM reservations WHERE id = ? AND uid = ?', id, uid)) {
    if (!await insertBooking(run, { id, uid, ...request, createdAt: timestamp })) {
      return reply('That time is unavailable or already reserved. Choose another time.');
    }
    if (remindersEnabled) {
      await run(
        'INSERT OR IGNORE INTO discord_reminders(booking_id, recipient, day, start) VALUES (?, ?, ?, ?)',
        id, await encryptRecipient(env, discordId), request.day, request.start
      );
    }
    await sendStaffNotice(env, request);
  }

  const time = `${request.day} ${formatMinute(request.start)}–${formatMinute(request.end)}`;
  return reply([
    `Reserved: ${time}. Reference: ${id}`,
    'Bocal notice is recorded automatically.',
    'Collect the key 30 minutes before and return it immediately afterward. ' + (remindersEnabled
      ? 'A private DM reminder is scheduled one hour before your interview. Your encrypted delivery ID is removed afterward.'
      : 'Private reminders are not enabled yet.')
  ].join('\n'));
}

/** Runs the command on the caller's own active booking. */
async function withOwnBooking(context, command) {
  const id = context.interaction.data.options?.find(option => option.name === 'reference')?.value;
  if (typeof id !== 'string' || !/^discord-\d{16,22}$/.test(id)) {
    return reply('Enter your reservation reference.');
  }
  const reservation = await context.first(
    'SELECT id, day, start, end, notified_at, collected_at, cancelled_at FROM reservations WHERE id = ? AND uid = ?',
    id, context.uid
  );
  if (!reservation || reservation.cancelled_at) return reply('No active reservation with that reference.');
  return command(context, reservation);
}

async function cancel({ uid, run, now, timestamp }, reservation) {
  if (!isCancellable(reservation, now)) {
    return reply('Only unstarted reservations without a collected key may be cancelled.');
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
