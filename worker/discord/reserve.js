import { REMINDER_MINUTES } from '../../shared/rules.js';
import { campusNow, formatMinute } from '../../shared/time.js';
import { insertBooking, LIMIT_MESSAGE, queries } from '../bookings.js';
import { connectInstructions, findOwner } from './accounts.js';
import { sendDirectMessage } from './client.js';
import { isDiscordId } from './config.js';
import { encryptRecipient } from './privacy.js';
import { parseRequest } from './request-parser.js';
import { sendStaffNotice } from './staff-notice.js';

// Discord shows an error when a command is not answered within three seconds.
const MAX_WAIT_MS = 1500;

/**
 * Books the room from a written request and returns the answer for the student:
 * a confirmation, or the rule that was not met. `requestId` is the Discord ID of
 * the message or form, so one delivered twice is booked once. `isDirectMessage` means
 * that the student is already in a conversation with the bot.
 */
export async function reserveFromText(env, { discordId, requestId, text, isDirectMessage = false }) {
  const { first, run } = queries(env);
  const owner = await findOwner(env, discordId);
  if (!owner) return connectInstructions(env);
  const request = parseRequest(text, campusNow(), owner.login);
  if (request.error) return request.error;
  if (!isDiscordId(requestId)) return 'Invalid request.';

  const { uid } = owner;
  const createdAt = new Date().toISOString();
  const login = owner.login ?? await linkLogin({ first, run }, { uid, login: request.login, createdAt });
  if (login !== request.login) {
    return `Your Discord account has a reservation under the login "${login}", so it can only book as "${login}". `
      + 'If that login is wrong, cancel its reservation with /room-cancel, then book again with the right one.';
  }

  const id = `discord-${requestId}`;
  const confirmation = `Reserved: ${request.day} ${formatMinute(request.start)}–${formatMinute(request.end)}.`;
  if (await first('SELECT id FROM reservations WHERE id = ? AND uid = ?', id, uid)) return confirmation;

  const problem = await insertBooking({ first, run }, { id, uid, ...request, createdAt });
  if (problem === 'limit') return LIMIT_MESSAGE;
  if (problem) return 'That time is unavailable or already reserved. Choose another time.';
  await run(
    'INSERT OR IGNORE INTO discord_reminders(booking_id, recipient, day, start) VALUES (?, ?, ?, ?)',
    id, await encryptRecipient(env, discordId), request.day, request.start
  );
  await sendStaffNotice(env, request);

  // This message also shows whether Discord will let the reminder through later.
  const canRemind = isDirectMessage || await Promise.race([
    sendDirectMessage(env, discordId,
      `${confirmation} I will remind you here ${REMINDER_MINUTES} minutes before.`, `c${id.slice(-24)}`),
    new Promise(resolve => setTimeout(resolve, MAX_WAIT_MS, true))
  ]);
  return [
    confirmation,
    canRemind
      ? `The bot will remind you by direct message ${REMINDER_MINUTES} minutes before.`
      : 'Discord does not let the bot message you, so you will not get a reminder. '
        + 'To get one next time, allow direct messages from the bot or join a server that has it.',
    `Collect the key at Bocal from ${REMINDER_MINUTES} minutes before, and return it as soon as you finish.`,
    'To cancel your last reservation, use /room-cancel.'
  ].join('\n');
}

/**
 * Demo mode only: links a Discord account to the login it typed and returns the login it is linked to.
 * The link can change only while the account has no reservation, apart from cancelled
 * ones, so that nobody books under several names.
 */
async function linkLogin({ first, run }, { uid, login, createdAt }) {
  await run(
    `INSERT INTO profiles(uid, login, intra_login, role, approved, created_at)
     VALUES (?, ?, ?, 'student', 0, ?)
     ON CONFLICT(uid) DO UPDATE SET intra_login = excluded.intra_login
     WHERE NOT EXISTS (SELECT 1 FROM reservations WHERE uid = excluded.uid AND cancelled_at IS NULL)`,
    uid, uid, login, createdAt
  );
  return (await first('SELECT intra_login FROM profiles WHERE uid = ?', uid)).intra_login;
}
