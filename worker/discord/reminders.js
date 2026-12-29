import { DAY_MINUTES, hasStarted } from '../../shared/rules.js';
import { campusNow, formatMinute, shiftDay } from '../../shared/time.js';
import { queries } from '../bookings.js';
import { isDemo } from '../config.js';
import { fail, json } from '../http.js';
import { areRemindersEnabled, isDiscordId, isDiscordReady } from './config.js';
import { decryptRecipient } from './privacy.js';

const DISCORD_API = 'https://discord.com/api/v10';
const LEAD_MINUTES = 60;
const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const BATCH_SIZE = 50;

/** Called every few minutes by a scheduler that holds the job secret. */
export async function deliverReminders(req, env) {
  const isAuthorized = isDiscordReady(env)
    && areRemindersEnabled(env)
    && req.method === 'POST'
    && req.headers.get('authorization') === `Bearer ${env.DISCORD_REMINDER_JOB_SECRET}`;
  if (!isAuthorized) return fail('Not found', 404);
  if (isDemo(env)) return json({ ok: true, test: true });

  const { all, run } = queries(env);
  const now = campusNow();
  const forget = id => run('DELETE FROM discord_reminders WHERE booking_id = ?', id);
  const reminders = await all(
    `SELECT d.*, r.end FROM discord_reminders d JOIN reservations r ON r.id = d.booking_id
     WHERE r.cancelled_at IS NULL AND d.day <= ? AND d.next_attempt <= ? LIMIT ${BATCH_SIZE}`,
    shiftDay(now.day, 1), Date.now()
  );

  for (const reminder of reminders) {
    if (hasStarted(reminder, now)) {
      await forget(reminder.booking_id);
      continue;
    }
    if (!isDue(reminder, now)) continue;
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
  return json({ ok: true });
}

/** Due one hour before the start, which is the previous day for a 00:15 interview. */
function isDue({ day, start }, now) {
  const dueDay = start < LEAD_MINUTES ? shiftDay(day, -1) : day;
  const dueMinute = (start - LEAD_MINUTES + DAY_MINUTES) % DAY_MINUTES;
  return now.day > dueDay || (now.day === dueDay && now.minute >= dueMinute);
}

/** Failures are silent on purpose: no student data in logs, and the next run retries. */
async function sendReminder(env, { recipient, day, start, end }) {
  const post = (path, body) => fetch(DISCORD_API + path, {
    method: 'POST',
    headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000)
  });
  try {
    const channel = await post('/users/@me/channels', { recipient_id: await decryptRecipient(env, recipient) });
    if (!channel.ok) return false;
    const { id } = await channel.json();
    if (!isDiscordId(id)) return false;
    const message = await post(`/channels/${id}/messages`, {
      content: `Interview room reminder: ${day} ${formatMinute(start)}–${formatMinute(end)}. Collect the key 30 minutes before your interview at Bocal and return it once finished.`,
      allowed_mentions: { parse: [] }
    });
    return message.ok;
  } catch {
    return false;
  }
}
