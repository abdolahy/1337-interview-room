import { formatMinute } from '../../shared/time.js';
import { isDemo } from '../config.js';

const WEBHOOK_PATH = /^\/api\/webhooks\/\d+\/[\w-]+$/;

/**
 * Optional message to a staff-only channel, without the student's identity.
 * The booking is already saved, so a failed notice never fails the request.
 */
export async function sendStaffNotice(env, { day, start, end }) {
  if (!env.DISCORD_STAFF_WEBHOOK || isDemo(env)) return false;
  try {
    const url = new URL(env.DISCORD_STAFF_WEBHOOK);
    if (url.origin !== 'https://discord.com' || !WEBHOOK_PATH.test(url.pathname)) return false;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `Interview room: new reservation for ${day} ${formatMinute(start)}–${formatMinute(end)}. See staff records for handover.`,
        allowed_mentions: { parse: [] }
      }),
      signal: AbortSignal.timeout(1200)
    });
    return response.ok;
  } catch {
    return false;
  }
}
