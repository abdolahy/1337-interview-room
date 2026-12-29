// The test site on a public host: npm run host. See docs/HOSTING.md.

import { join } from 'node:path';
import { backUpDaily } from './lib/backups.mjs';
import { startDiscordBot } from './lib/discord-bot.mjs';
import { openDatabase } from './lib/database.mjs';
import { fillTestSite } from './lib/demo-data.mjs';
import { createHostedServer } from './lib/hosted-server.mjs';
import { REVIEWER_EMAIL } from './lib/review-server.mjs';

const MIN_PASSWORD_LENGTH = 12;
const BACKUP_CHECK_MS = 60 * 60 * 1000;

// Railway sets the two RAILWAY_ values itself.
const {
  PORT, SITE_PASSWORD = '',
  SITE_HOST = process.env.RAILWAY_PUBLIC_DOMAIN,
  DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH
} = process.env;

const problems = [
  !(Number(PORT) > 0) && 'PORT is missing.',
  !SITE_HOST && 'SITE_HOST is missing: the public name of the site, without https://.',
  !DATA_DIR && 'DATA_DIR is missing: a folder on a permanent disk.',
  SITE_PASSWORD.length < MIN_PASSWORD_LENGTH && `SITE_PASSWORD must have at least ${MIN_PASSWORD_LENGTH} characters.`
].filter(Boolean);
if (problems.length) {
  console.error(['The site did not start:', ...problems].join('\n- '));
  process.exit(1);
}

const { sqlite, DB } = openDatabase(join(DATA_DIR, 'reservations.sqlite'));
const backUp = () => {
  try {
    backUpDaily(sqlite, join(DATA_DIR, 'backups'));
  } catch (error) {
    console.error('Backup failed:', error.message);
  }
};
backUp();
setInterval(backUp, BACKUP_CHECK_MS);

const discordSettings = Object.fromEntries(
  Object.entries(process.env).filter(([name, value]) => name.startsWith('DISCORD_') && value));
// The site password does not cover Discord, so there the bot must be limited to one server.
const hasBot = Boolean(discordSettings.DISCORD_BOT_TOKEN && discordSettings.DISCORD_GUILD_ID);
const env = { ...(hasBot && discordSettings), DB, DEMO_MODE: '1', INITIAL_STAFF_EMAIL: REVIEWER_EMAIL };

if (process.env.SAMPLE_BOOKINGS === '1') await fillTestSite(env);

const server = createHostedServer(env, { host: SITE_HOST, password: SITE_PASSWORD });
server.listen(Number(PORT), () => {
  console.log(`The test site is running at https://${SITE_HOST}.`);
  if (hasBot) startDiscordBot(env);
  else console.log('Discord bot is off. It needs DISCORD_BOT_TOKEN, DISCORD_DATA_KEY and DISCORD_GUILD_ID.');
});

process.once('SIGTERM', () => {
  sqlite.close();
  process.exit(0);
});
