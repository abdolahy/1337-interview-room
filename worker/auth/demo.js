import { isDemo } from '../config.js';
import { fail, isSameOrigin, json, readJsonObject, tooManyRequests } from '../http.js';
import { isRateLimited } from '../rate-limit.js';
import { isSiteOwner } from './identity.js';
import { signOut } from './intra42.js';
import { prepareSession } from './session.js';

const MAX_SIGN_INS_PER_MINUTE = 60;
const TEST_LOGINS = { staff: 'teststaff', student: 'teststudent' };

export async function demoSignIn(req, env, url) {
  if (!isDemo(env)) return fail('Test accounts are disabled.', 404);
  if (req.method !== 'POST' || !isSameOrigin(req, url)) return fail('Invalid sign-in request.', 403);
  if (!isSiteOwner(req, env)) return fail('Test accounts are available only to the site owner.', 403);

  if (isRateLimited('demo-sign-in', MAX_SIGN_INS_PER_MINUTE)) return tooManyRequests();

  const role = (await readJsonObject(req))?.role;
  if (role !== 'staff' && role !== 'student') return fail('Invalid test account.');

  const uid = `demo:${role}`;
  const login = TEST_LOGINS[role];
  const session = await prepareSession(env, uid);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO profiles(uid, login, intra_login, role, approved, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    ).bind(uid, uid, login, role, new Date().toISOString()),
    ...session.statements
  ]);
  return json({ ok: true }, 200, { 'Set-Cookie': session.cookie });
}

export function demoSignOut(req, env, url) {
  return isDemo(env) ? signOut(req, env, url) : fail('Test accounts disabled', 404);
}
