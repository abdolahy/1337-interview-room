// Ties a Discord account to a verified 42 account. The student signs in on the site,
// gets a one-time code there and enters it in Discord. The code starts on the site, not
// in Discord, so that nobody can send a student a link that connects the wrong account.

import { queries } from '../bookings.js';
import { sha256 } from '../bytes.js';
import { isDemo } from '../config.js';
import { ownerUid } from './privacy.js';

const CODE_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32, without 0, 1, I and O
const CODE_LENGTH = 8;
export const CODE_MINUTES = 10;

/** Students connect again after this, so that people who left 1337 lose access. */
const LINK_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Who a Discord account books as: { uid, login }, or null when it is not connected.
 * Demo mode has no 42 accounts, so the login is null there and the student types one.
 */
export async function findOwner(env, discordId) {
  const discordUid = await ownerUid(env, discordId);
  if (isDemo(env)) return { uid: discordUid, login: null };
  return queries(env).first(
    `SELECT p.uid, p.intra_login AS login
     FROM discord_links l JOIN profiles p ON p.uid = l.uid
     WHERE l.discord_uid = ? AND l.linked_at > ? AND p.role = 'student' AND p.approved = 1`,
    discordUid, Date.now() - LINK_DAYS * DAY_MS
  );
}

/** A new code for a signed-in student. It replaces their earlier one. Only its hash is stored. */
export async function createCode(env, uid) {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  const code = Array.from(bytes, byte => CODE_CHARACTERS[byte % CODE_CHARACTERS.length]).join('');
  await queries(env).run(
    'INSERT OR REPLACE INTO discord_link_codes(code_hash, uid, expires_at) VALUES (?, ?, ?)',
    await sha256(code), uid, Date.now() + CODE_MINUTES * 60 * 1000
  );
  return code;
}

/** Uses up a code and returns the answer for the student. */
export async function connect(env, discordId, text) {
  if (isDemo(env)) return 'This test version needs no connection. Use /reserve.';
  const code = String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Reading and deleting in one statement means that a code never works twice.
  const used = await queries(env).first(
    'DELETE FROM discord_link_codes WHERE code_hash = ? RETURNING uid, expires_at', await sha256(code));
  if (!used || used.expires_at <= Date.now()) {
    return `That code is wrong or has expired. ${connectInstructions(env)}`;
  }
  // One Discord account for each student, so connecting a new one disconnects the old one.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM discord_links WHERE uid = ?').bind(used.uid),
    env.DB.prepare('INSERT OR REPLACE INTO discord_links(discord_uid, uid, linked_at) VALUES (?, ?, ?)')
      .bind(await ownerUid(env, discordId), used.uid, Date.now())
  ]);
  const owner = await findOwner(env, discordId);
  return owner
    ? `Connected as ${owner.login}. You can now use /reserve.`
    : 'Only 1337 students can book from Discord.';
}

export function connectInstructions({ INTRA42_REDIRECT_URI: address }) {
  if (!address) return 'Booking from Discord is not available yet.';
  return `Only 1337 students can book, so connect your 42 account first. Sign in at ${new URL(address).origin}, `
    + 'choose "Add to Discord" and get a code. Then use /room-connect here with that code.';
}
