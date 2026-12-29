// Manual accounts, used only when 42 Intra sign-in is not configured, and by the
// first staff member. The web pages do not call these routes.

import { isDemo, isIntraConfigured } from './config.js';
import { fail, json } from './http.js';

const INTRA_LOGIN = /^[a-z][a-z0-9_-]{1,19}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function register({ env, body, me, uid, email, provider, first, run, timestamp }) {
  if (isDemo(env)) return fail('Use the dedicated test account sign-in.', 403);
  if (me) return fail('You already have a profile.');
  const asStaff = body.staff === true;
  if (isIntraConfigured(env) && (provider !== 'chatgpt' || !asStaff)) {
    return fail('Students must sign in through 42 Intra.', 403);
  }
  const login = String(body.login || '').trim().toLowerCase();
  if (!INTRA_LOGIN.test(login)) return fail('Enter a valid Intra login.');
  if (!email) return fail('Your account must have an email address.');

  try {
    if (!asStaff) {
      await run(
        `INSERT INTO profiles(uid, email, login, role, approved, created_at)
         VALUES (?, ?, ?, 'student', 0, ?)`,
        uid, email, login, timestamp
      );
    } else if (await first('SELECT email FROM staff_invites WHERE email = ?', email)) {
      await run(
        `INSERT INTO profiles(uid, email, login, role, approved, created_at)
         VALUES (?, ?, ?, 'staff', 1, ?)`,
        uid, email, login, timestamp
      );
    } else {
      if (env.INITIAL_STAFF_EMAIL && email !== env.INITIAL_STAFF_EMAIL.toLowerCase()) {
        return fail('Your email is not authorized as staff.', 403);
      }
      // The first staff account is claimed atomically; everyone after needs an invitation.
      const result = await run(
        `INSERT INTO profiles(uid, email, login, role, approved, created_at)
         SELECT ?, ?, ?, 'staff', 1, ?
         WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE role = 'staff')`,
        uid, email, login, timestamp
      );
      if (!result.meta.changes) return fail('Your email is not invited as staff.', 403);
    }
  } catch (error) {
    if (String(error).includes('UNIQUE')) return fail('That Intra login already exists.', 409);
    throw error;
  }
  return json({ ok: true });
}

export async function approveStudent({ env, body, run }) {
  if (isDemo(env)) return fail('Test accounts are already approved.', 403);
  const result = await run(
    "UPDATE profiles SET approved = 1 WHERE uid = ? AND role = 'student'",
    String(body.uid || '')
  );
  return result.meta.changes ? json({ ok: true }) : fail('Student not found', 404);
}

export async function inviteStaff({ env, body, first, run, timestamp }) {
  if (isDemo(env)) return fail('Inviting real staff is disabled in test mode.', 403);
  const address = String(body.email || '').trim().toLowerCase();
  if (!EMAIL.test(address) || address.length > 254) return fail('Enter a valid email.');
  if (await first('SELECT uid FROM profiles WHERE email = ?', address)) {
    return fail('This email already has a profile. Use a separate staff account.');
  }
  await run('INSERT OR IGNORE INTO staff_invites(email, created_at) VALUES (?, ?)', address, timestamp);
  return json({ ok: true });
}
