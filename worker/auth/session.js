import { buildCookie, clearCookie, readCookie } from '../http.js';
import { isToken, randomToken, sha256 } from '../bytes.js';

const SESSION_COOKIE = '__Host-reservation42';
const SESSION_SECONDS = 12 * 60 * 60;

export const clearSessionCookie = () => clearCookie(SESSION_COOKIE);

/**
 * Prepares a new session. Only the token's hash is stored. The caller runs the
 * statements together with its own profile update, then sends the cookie.
 */
export async function prepareSession(env, uid) {
  const token = randomToken();
  const now = Date.now();
  return {
    cookie: buildCookie(SESSION_COOKIE, token, SESSION_SECONDS),
    statements: [
      env.DB.prepare('DELETE FROM intra_sessions WHERE expires_at <= ?').bind(now),
      env.DB.prepare('INSERT INTO intra_sessions(token_hash, uid, expires_at) VALUES (?, ?, ?)')
        .bind(await sha256(token), uid, now + SESSION_SECONDS * 1000)
    ]
  };
}

/** The signed-in profile { uid, email, role, intra_login }, or null. */
export async function findSessionProfile(req, env) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!isToken(token)) return null;
  return env.DB.prepare(
    `SELECT p.uid, p.email, p.role, p.intra_login
     FROM intra_sessions s JOIN profiles p ON p.uid = s.uid
     WHERE s.token_hash = ? AND s.expires_at > ?`
  ).bind(await sha256(token), Date.now()).first();
}

export async function deleteSession(req, env) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!isToken(token)) return;
  await env.DB.prepare('DELETE FROM intra_sessions WHERE token_hash = ?').bind(await sha256(token)).run();
}
