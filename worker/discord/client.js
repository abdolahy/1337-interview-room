import { isDiscordId } from './config.js';

const DISCORD_API = 'https://discord.com/api/v10';

/** Sends one request to Discord as the bot. */
export const postAsBot = (env, path, body) => fetch(DISCORD_API + path, {
  method: 'POST',
  headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(5000)
});

/**
 * Sends a direct message and returns whether Discord accepted it. Discord refuses
 * when the person blocks messages from apps. Failures are silent on purpose, so that
 * no student data reaches the logs. A repeated `nonce` is not delivered twice.
 */
export async function sendDirectMessage(env, discordId, content, nonce) {
  try {
    const channel = await postAsBot(env, '/users/@me/channels', { recipient_id: discordId });
    if (!channel.ok) return false;
    const { id } = await channel.json();
    if (!isDiscordId(id)) return false;
    const message = await postAsBot(env, `/channels/${id}/messages`, {
      content, nonce, enforce_nonce: true, allowed_mentions: { parse: [] }
    });
    return message.ok;
  } catch {
    return false;
  }
}
