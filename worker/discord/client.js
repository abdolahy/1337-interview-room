const DISCORD_API = 'https://discord.com/api/v10';

/** Sends one request to Discord as the bot. */
export const postAsBot = (env, path, body) => fetch(DISCORD_API + path, {
  method: 'POST',
  headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(5000)
});
