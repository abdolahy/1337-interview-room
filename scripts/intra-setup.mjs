// Saves the 42 application's ID and secret in .env: npm run intra:setup
// They are checked with 42 first, and the secret is never shown.

import { ask, saveSettings } from './lib/settings.mjs';

/** Why 42 does not accept the values, or null when it does. */
async function findProblem(id, secret) {
  if (!id || !secret) return 'Both values are needed, so nothing was saved.';
  try {
    const response = await fetch('https://api.intra.42.fr/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }),
      signal: AbortSignal.timeout(15_000)
    });
    if (response.ok) return null;
    return `42 refused these values (${response.status}), so nothing was saved. Copy both again from the application's page.`;
  } catch {
    return '42 could not be reached, so nothing was saved. Check your connection.';
  }
}

console.log("Copy both values from your application's page on Intra. Press Ctrl+C to stop.\n");
let id;
let secret;
let problem;
do {
  id = await ask('1. Paste the UID and press Enter: ');
  secret = await ask('2. Paste the SECRET and press Enter (it stays hidden): ', { isSecret: true });
  console.log('Checking with 42...');
  problem = await findProblem(id, secret);
  if (problem) console.log(`${problem}\n`);
} while (problem);

saveSettings({ INTRA42_CLIENT_ID: id, INTRA42_CLIENT_SECRET: secret });
console.log('42 accepted them, and they are saved. You can close this window.');
