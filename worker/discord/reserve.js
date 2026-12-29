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

  // The first login a Discord account submits stays with it.
  const uid = await ownerUid(env, discordId);
  const createdAt = new Date().toISOString();
  await run(
    `INSERT OR IGNORE INTO profiles(uid, login, intra_login, role, approved, created_at)
     VALUES (?, ?, ?, 'student', 0, ?)`,
    uid, uid, request.login, createdAt
  );
  const owner = await first('SELECT intra_login FROM profiles WHERE uid = ?', uid);
  if (owner?.intra_login !== request.login) {
    return 'This account already uses a different login. Ask Bocal to correct it.';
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
