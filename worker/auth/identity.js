import { isDemo, isIntraConfigured } from '../config.js';
import { findSessionProfile } from './session.js';

/**
 * Identity set by the hosting platform's own sign-in gate, or null. A browser could
 * send these headers too, so they count only where the host is known to replace them.
 */
function platformUser(req, env) {
  const id = req.headers.get('oai-authenticated-user-id');
  // Other sign-in methods own the IDs with a prefix, such as 'intra42:'.
  if (env.TRUST_PLATFORM_SIGN_IN !== '1' || !id || id.includes(':')) return null;
  return { id, email: (req.headers.get('oai-authenticated-user-email') || '').toLowerCase() };
}

export function isSiteOwner(req, env) {
  const owner = env.INITIAL_STAFF_EMAIL?.toLowerCase();
  return Boolean(owner) && platformUser(req, env)?.email === owner;
}

/**
 * Who is making this request: { uid, provider } or null.
 * A session only counts in its own portal, so a student session never opens
 * the staff page and a staff session never opens the student page.
 */
export async function identify(req, env) {
  const role = req.headers.get('x-room-portal') === 'staff' ? 'staff' : 'student';

  if (isDemo(env)) {
    if (!isSiteOwner(req, env)) return null;
    const profile = await findSessionProfile(req, env);
    return profile?.uid === `demo:${role}` && profile.role === role
      ? { uid: profile.uid, provider: 'demo' }
      : null;
  }

  if (isIntraConfigured(env)) {
    const profile = await findSessionProfile(req, env);
    if (profile?.role === role && profile.intra_login && profile.uid.startsWith('intra42:')) {
      return { uid: profile.uid, provider: '42' };
    }
    if (role !== 'staff') return null;
  }

  const visitor = platformUser(req, env);
  return visitor && { uid: visitor.id, provider: 'platform' };
}
