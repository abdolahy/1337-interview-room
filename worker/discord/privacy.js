// Discord user IDs are never stored in readable form. A booking's owner is a keyed
// hash of the ID; a reminder's recipient is encrypted until the reminder is done.

import { fromHex, toHex } from '../bytes.js';
import { isDemo } from '../config.js';

const encoder = new TextEncoder();

const importDataKey = (env, algorithm, usage) =>
  crypto.subtle.importKey('raw', fromHex(env.DISCORD_DATA_KEY), algorithm, false, [usage]);

export async function ownerUid(env, discordId) {
  const key = await importDataKey(env, { name: 'HMAC', hash: 'SHA-256' }, 'sign');
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`owner:${discordId}`));
  return (isDemo(env) ? 'demo:discord:' : 'discord:') + toHex(signature);
}

export async function encryptRecipient(env, discordId) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importDataKey(env, 'AES-GCM', 'encrypt');
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(discordId));
  return `${toHex(iv)}:${toHex(body)}`;
}

export async function decryptRecipient(env, value) {
  const [iv, body] = value.split(':').map(fromHex);
  const key = await importDataKey(env, 'AES-GCM', 'decrypt');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body));
}
