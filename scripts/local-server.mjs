// Local review with fictional accounts: npm start

import { startDiscordBot } from './lib/discord-bot.mjs';
import { REVIEW_DATABASE, openDatabase } from './lib/database.mjs';
import { seedDemoData } from './lib/demo-data.mjs';
import { readPort } from './lib/port.mjs';
import { REVIEWER_EMAIL, createReviewServer } from './lib/review-server.mjs';

const port = readPort();
const { DB } = openDatabase(REVIEW_DATABASE);
// Optional Discord settings come from .env; everything else is fixed for the review.
const discordSettings = Object.fromEntries(
  Object.entries(process.env).filter(([name, value]) => name.startsWith('DISCORD_') && value));
const env = { ...discordSettings, DB, DEMO_MODE: '1', INITIAL_STAFF_EMAIL: REVIEWER_EMAIL };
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

await seedDemoData(env);
// Loopback only: never listen on a network address.
server.listen(port, '127.0.0.1', () => {
  console.log(`1337 Reservations review is running at http://localhost:${port} (demo only).`);
  console.log('Press Ctrl+C to stop.');
  if (env.DISCORD_BOT_TOKEN) startDiscordBot(env);
});
