// Reminds students who booked from Discord with a direct message.

import { hasStarted, isReminderDue } from '../../shared/rules.js';
import { campusNow, formatMinute, shiftDay } from '../../shared/time.js';
import { queries } from '../bookings.js';
import { fail, json } from '../http.js';
import { sendDirectMessage } from './client.js';
import { hasDataKey } from './config.js';
import { decryptRecipient } from './privacy.js';

const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const BATCH_SIZE = 50;

/** For a hosted site, where a scheduler that holds the job secret calls this every few minutes. */
export async function deliverReminders(req, env) {
  const isAuthorized = env.DISCORD_ENABLED === '1' && hasDataKey(env)
    && Boolean(env.DISCORD_BOT_TOKEN && env.DISCORD_REMINDER_JOB_SECRET)
    && req.method === 'POST'
    && req.headers.get('authorization') === `Bearer ${env.DISCORD_REMINDER_JOB_SECRET}`;
  if (!isAuthorized) return fail('Not found', 404);
  await sendDueReminders(env);
  return json({ ok: true });
}

export async function sendDueReminders(env) {
  const { all, run } = queries(env);
  const now = campusNow();
  const forget = id => run('DELETE FROM discord_reminders WHERE booking_id = ?', id);
  const reminders = await all(
    `SELECT d.*, r.end FROM discord_reminders d JOIN reservations r ON r.id = d.booking_id
     WHERE r.cancelled_at IS NULL AND d.day <= ? AND d.next_attempt <= ?
     ORDER BY d.day, d.start LIMIT ${BATCH_SIZE}`,
    shiftDay(now.day, 1), Date.now()
  );

  for (const reminder of reminders) {
    if (hasStarted(reminder, now)) {
      await forget(reminder.booking_id);
      continue;
    }
    if (!isReminderDue(reminder, now)) continue;
    if (reminder.attempts >= MAX_ATTEMPTS) {
      await forget(reminder.booking_id);
      continue;
    }
    // Claim the reminder first, so overlapping runs do not send it twice.
    const claim = await run(
      'UPDATE discord_reminders SET attempts = attempts + 1, next_attempt = ? WHERE booking_id = ? AND next_attempt <= ?',
      Date.now() + RETRY_AFTER_MS, reminder.booking_id, Date.now()
    );
    if (claim.meta.changes && await sendReminder(env, reminder)) await forget(reminder.booking_id);
  }

  await run(
    `DELETE FROM discord_reminders WHERE NOT EXISTS (
       SELECT 1 FROM reservations r
       WHERE r.id = discord_reminders.booking_id AND r.cancelled_at IS NULL
     )`
  );
}

async function sendReminder(env, { booking_id: id, recipient, day, start, end }) {
  let discordId;
  try {
    discordId = await decryptRecipient(env, recipient);
  } catch {
    return false; // DISCORD_DATA_KEY has changed since the booking
  }
  return sendDirectMessage(env, discordId,
    `Reminder: your interview room is reserved on ${day}, ${formatMinute(start)}–${formatMinute(end)}. `
    + 'You can collect the key at Bocal now. Return it as soon as you finish.',
    `r${id.slice(-24)}`);
}
