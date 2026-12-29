// Saves the bot token in .env and registers the commands: npm run discord:setup
// The token is checked with Discord first and is never shown.

import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const ENV_FILE = new URL('../.env', import.meta.url);
const TOKEN = /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/;

function askHidden(question) {
  return new Promise(resolve => {
    const { stdin, stdout } = process;
    let answer = '';
    stdout.write(question);
    stdin.setRawMode(true).setEncoding('utf8').resume();
    stdin.on('data', function onData(chunk) {
      for (const key of chunk) {
        if (key === '\u0003') process.exit(130); // Ctrl+C
        if (key === '\r' || key === '\n') {
          stdin.off('data', onData).setRawMode(false).pause();
          stdout.write('\n');
          resolve(answer.trim());
          return;
        }
        answer = key === '\u007f' ? answer.slice(0, -1) : answer + key;
      }
    });
  });
}

async function findProblem(token) {
  if (!TOKEN.test(token)) {
    return 'That is not a bot token, so nothing was saved. Copy the token on the Bot page, then paste it here.';
  }
  const response = await fetch('https://discord.com/api/v10/applications/@me', {
    headers: { authorization: `Bot ${token}` }
  });
  return response.ok ? null : `Discord refused that token (${response.status}). Reset it on the Bot page and copy the new one.`;
}

function saveSettings(settings) {
  const lines = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8').trimEnd().split('\n') : [];
  const kept = lines.filter(line => !Object.keys(settings).some(name => line.startsWith(`${name}=`)));
  const added = Object.entries(settings).map(([name, value]) => `${name}=${value}`);
  writeFileSync(ENV_FILE, [...kept, ...added, ''].join('\n'), { mode: 0o600 });
  chmodSync(ENV_FILE, 0o600);
}

if (!process.stdin.isTTY) throw new Error('Run this in a terminal.');

let token;
let problem;
do {
  token = await askHidden('Paste the Discord bot token and press Enter (it stays hidden): ');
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
