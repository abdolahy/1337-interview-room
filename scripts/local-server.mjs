// npm start: a local review with fictional accounts, or with real 42 sign-in when .env
// has the 42 application's ID and secret.

import { startDiscordBot } from './lib/discord-bot.mjs';
import { REVIEW_DATABASE, openDatabase } from './lib/database.mjs';
import { seedDemoData } from './lib/demo-data.mjs';
import { readPort } from './lib/port.mjs';
import { REVIEWER_EMAIL, createReviewServer } from './lib/review-server.mjs';

const port = readPort();
const { DB } = openDatabase(REVIEW_DATABASE);
const { INTRA42_CLIENT_ID, INTRA42_CLIENT_SECRET } = process.env;
const usesIntra = Boolean(INTRA42_CLIENT_ID && INTRA42_CLIENT_SECRET);
const signInSettings = usesIntra
  ? {
    INTRA42_CLIENT_ID,
    INTRA42_CLIENT_SECRET,
    INTRA42_CAMPUSES: process.env.INTRA42_CAMPUSES,
    INTRA42_REDIRECT_URI: process.env.INTRA42_REDIRECT_URI || `http://localhost:${port}/auth/42/callback`
  }
  : { DEMO_MODE: '1', INITIAL_STAFF_EMAIL: REVIEWER_EMAIL };
const discordSettings = Object.fromEntries(
  Object.entries(process.env).filter(([name, value]) => name.startsWith('DISCORD_') && value));
const env = { ...discordSettings, DB, ...signInSettings };
const server = createReviewServer(env);

server.once('error', error => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error([
    `Port ${port} is already in use.`,
    `If the review is already running, open http://localhost:${port}.`,
    `Otherwise choose another port: PORT=${port + 1} npm start`
  ].join('\n'));
  process.exit(1);
});

if (!usesIntra) await seedDemoData(env);
// Loopback only: never listen on a network address.
server.listen(port, '127.0.0.1', () => {
  console.log(`1337 Reservations review is running at http://localhost:${port} (${usesIntra ? '42 sign-in' : 'demo only'}).`);
  console.log('Press Ctrl+C to stop.');
  if (env.DISCORD_BOT_TOKEN) startDiscordBot(env);
});
