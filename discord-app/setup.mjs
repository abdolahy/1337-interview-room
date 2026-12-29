// Saves the bot token in .env and registers the commands: npm run discord:setup
// The token is checked with Discord first and is never shown.

import { randomBytes } from 'node:crypto';
import { ask, saveSettings } from '../scripts/lib/settings.mjs';

const TOKEN = /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/;

async function findProblem(token) {
  if (!TOKEN.test(token)) {
    return 'That is not a bot token, so nothing was saved. Copy the token on the Bot page, then paste it here.';
  }
  const response = await fetch('https://discord.com/api/v10/applications/@me', {
    headers: { authorization: `Bot ${token}` }
  });
  return response.ok ? null : `Discord refused that token (${response.status}). Reset it on the Bot page and copy the new one.`;
}

let token;
let problem;
do {
  token = await ask('Paste the Discord bot token and press Enter (it stays hidden): ', { isSecret: true });
  problem = await findProblem(token);
  if (problem) console.log(`${problem}\n`);
} while (problem);

saveSettings({
  DISCORD_BOT_TOKEN: token,
  // Changing this key would disconnect earlier Discord bookings from their owners.
  DISCORD_DATA_KEY: process.env.DISCORD_DATA_KEY || randomBytes(32).toString('hex')
});
console.log('Token saved.');

process.env.DISCORD_BOT_TOKEN = token;
await import('./register.mjs');
console.log('Done. Restart the app with npm start to bring the bot online.');
