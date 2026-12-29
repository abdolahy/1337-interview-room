import { formatMinute, campusNow } from '../../shared/time.js';
import { insertBooking, LIMIT_MESSAGE, queries } from '../bookings.js';
import { areRemindersEnabled, isDiscordId } from './config.js';
import { encryptRecipient, ownerUid } from './privacy.js';
import { parseRequest } from './request-parser.js';
import { sendStaffNotice } from './staff-notice.js';

/**
 * Books the room from a written request and returns the answer for the student:
 * a confirmation, or the rule that was not met. `requestId` is the Discord ID of
 * the message or form, so one delivered twice is booked once.
 */
export async function reserveFromText(env, { discordId, requestId, text }) {
  const { first, run } = queries(env);
  const request = parseRequest(text, campusNow());
  if (request.error) return request.error;
  if (!isDiscordId(requestId)) return 'Invalid request.';

  const uid = await ownerUid(env, discordId);
  const createdAt = new Date().toISOString();
  const login = await linkLogin({ first, run }, { uid, login: request.login, createdAt });
  if (login !== request.login) {
    return `Your Discord account has a reservation under the login "${login}", so it can only book as "${login}". `
      + 'If that login is wrong, cancel its reservation with /room-cancel, then book again with the right one.';
  }

  const id = `discord-${requestId}`;
  const remindersEnabled = areRemindersEnabled(env);
  if (!await first('SELECT id FROM reservations WHERE id = ? AND uid = ?', id, uid)) {
    const problem = await insertBooking({ first, run }, { id, uid, ...request, createdAt });
    if (problem === 'limit') return LIMIT_MESSAGE;
    if (problem) return 'That time is unavailable or already reserved. Choose another time.';
    if (remindersEnabled) {
      await run(
        'INSERT OR IGNORE INTO discord_reminders(booking_id, recipient, day, start) VALUES (?, ?, ?, ?)',
        id, await encryptRecipient(env, discordId), request.day, request.start
      );
    }
    await sendStaffNotice(env, request);
  }

  return [
    `Reserved: ${request.day} ${formatMinute(request.start)}–${formatMinute(request.end)}. Reference: ${id}`,
    'Bocal sees it on the staff page.',
    'Collect the key 30 minutes before and return it immediately afterward. ' + (remindersEnabled
      ? 'A private DM reminder is scheduled one hour before your interview. Your encrypted delivery ID is removed afterward.'
      : 'Private reminders are not enabled yet.')
  ].join('\n');
}

/**
 * Links a Discord account to an Intra login and returns the login it is linked to.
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
