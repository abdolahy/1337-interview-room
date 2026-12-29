import { isDemo, isIntraConfigured } from '../config.js';
import { findSessionProfile } from './session.js';

/** Identity set by the hosting platform's own sign-in gate, never by the browser. */
export const platformUser = req => ({
  id: req.headers.get('oai-authenticated-user-id'),
  email: (req.headers.get('oai-authenticated-user-email') || '').toLowerCase()
});

export function isSiteOwner(req, env) {
  const { id, email } = platformUser(req);
  return Boolean(id && env.INITIAL_STAFF_EMAIL) && email === env.INITIAL_STAFF_EMAIL.toLowerCase();
}

/**
 * Who is making this request: { uid, email, provider } or null.
 * A session only counts in its own portal, so a student session never opens
 * the staff page and a staff session never opens the student page.
 */
export async function identify(req, env) {
  const role = req.headers.get('x-room-portal') === 'staff' ? 'staff' : 'student';

  if (isDemo(env)) {
    if (!isSiteOwner(req, env)) return null;
    const profile = await findSessionProfile(req, env);
    return profile?.uid === `demo:${role}` && profile.role === role
      ? { uid: profile.uid, email: profile.email, provider: 'demo' }
      : null;
  }

  if (isIntraConfigured(env)) {
    const profile = await findSessionProfile(req, env);
    if (profile?.role === role && profile.intra_login && profile.uid.startsWith('intra42:')) {
      return { uid: profile.uid, email: profile.email, provider: '42' };
    }
    if (role !== 'staff') return null;
  }

  const { id, email } = platformUser(req);
  return id ? { uid: id, email, provider: 'chatgpt' } : null;
}
