import { isToken, randomToken } from '../bytes.js';
import { isIntraConfigured } from '../config.js';
import { buildCookie, clearCookie, fail, isSameOrigin, readCookie, redirect } from '../http.js';
import { clearSessionCookie, deleteSession, prepareSession } from './session.js';

const INTRA_API = 'https://api.intra.42.fr';
const STATE_COOKIE = '__Host-reservation-state';
const PORTAL_COOKIE = '__Host-reservation-portal';
const SIGN_IN_SECONDS = 600;
/** The 1337 campuses. INTRA42_CAMPUSES can narrow them down, such as 'benguerir, rabat'. */
const CAMPUS_NAMES = ['1337', 'khouribga', 'benguerir', 'ben guerir', 'rabat', 'tetouan'];
const CAMPUS_COUNTRIES = [undefined, 'Morocco', 'Maroc'];

const clearSignInCookies = () => [clearCookie(STATE_COOKIE), clearCookie(PORTAL_COOKIE)];

/** The page turns these codes into messages; see web/sign-in.js. */
const signInError = code =>
  redirect(`/?auth_error=${encodeURIComponent(code)}`, clearSignInCookies());

const isStaff = user => user['staff?'] === true;

const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

/**
 * Active students and staff of a 1337 campus. Intra also lists campuses that someone
 * only visited, so when it says which one is their own, only that one counts.
 */
function isEligible(env, user) {
  if (!Number.isInteger(user.id) || typeof user.login !== 'string' || !user.login) return false;
  if (user['active?'] === false) return false;
  if (!isStaff(user) && user.kind && user.kind !== 'student') return false;
  if (!Array.isArray(user.campus)) return false;
  const chosen = plain(env.INTRA42_CAMPUSES || '').split(',').map(name => name.trim()).filter(Boolean);
  const names = chosen.length ? chosen : CAMPUS_NAMES;
  const own = Array.isArray(user.campus_users) && user.campus_users.find(link => link.is_primary);
  return user.campus.some(campus =>
    typeof campus.name === 'string'
    && (!own || campus.id === own.campus_id)
    && names.some(name => plain(campus.name).includes(name))
    && CAMPUS_COUNTRIES.includes(campus.country));
}

export async function handleIntraRoute(req, env, url) {
  if (url.pathname === '/auth/42/logout') return signOut(req, env, url);
  if (!isIntraConfigured(env)) return signInError('not_configured');
  if (req.method !== 'GET') return fail('Method not allowed', 405);
  if (url.pathname === '/auth/42/start') return startSignIn(env, url);
  if (url.pathname === '/auth/42/callback') return finishSignIn(req, env, url);
  return fail('Not found', 404);
}

export async function signOut(req, env, url) {
  if (req.method !== 'POST' || !isSameOrigin(req, url)) return fail('Invalid sign-out request', 403);
  await deleteSession(req, env);
  return new Response(null, {
    status: 204,
    headers: { 'Set-Cookie': clearSessionCookie(), 'Cache-Control': 'no-store' }
  });
}

function startSignIn(env, url) {
  const state = randomToken();
  const portal = url.searchParams.get('role') === 'staff' ? 'staff' : 'student';
  const query = new URLSearchParams({
    client_id: env.INTRA42_CLIENT_ID,
    redirect_uri: env.INTRA42_REDIRECT_URI,
    response_type: 'code',
    scope: 'public',
    state
  });
  return redirect(`${INTRA_API}/oauth/authorize?${query}`, [
    buildCookie(STATE_COOKIE, state, SIGN_IN_SECONDS),
    buildCookie(PORTAL_COOKIE, portal, SIGN_IN_SECONDS)
  ]);
}

async function finishSignIn(req, env, url) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || !isToken(state) || state !== readCookie(req, STATE_COOKIE)) {
    return signInError('invalid_state');
  }

  try {
    const accessToken = await exchangeCode(env, code);
    if (!accessToken) return signInError('token_failed');
    const user = await fetchIntraUser(accessToken);
    if (!user) return signInError('identity_failed');
    if (!isEligible(env, user)) return signInError('campus_required');

    // The role comes from Intra; the portal cookie only says which page was asked for.
    const role = isStaff(user) ? 'staff' : 'student';
    if (readCookie(req, PORTAL_COOKIE) === 'staff' && role !== 'staff') {
      return signInError('staff_required');
    }

    const uid = `intra42:${user.id}`;
    const session = await prepareSession(env, uid);
    await env.DB.batch([saveProfile(env, uid, user, role), ...session.statements]);
    return redirect(role === 'staff' ? '/staff' : '/', [...clearSignInCookies(), session.cookie]);
  } catch (error) {
    console.error('42 OAuth callback failed', error?.name || 'unknown');
    return signInError('login_failed');
  }
}

async function exchangeCode(env, code) {
  const response = await fetch(`${INTRA_API}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: env.INTRA42_CLIENT_ID,
      client_secret: env.INTRA42_CLIENT_SECRET,
      code,
      redirect_uri: env.INTRA42_REDIRECT_URI
    }),
    redirect: 'error'
  });
  if (!response.ok) return null;
  const { access_token: accessToken } = await response.json();
  return typeof accessToken === 'string' ? accessToken : null;
}

async function fetchIntraUser(accessToken) {
  const response = await fetch(`${INTRA_API}/v2/me`, {
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
    redirect: 'error'
  });
  return response.ok ? response.json() : null;
}

/** Keeps only the Intra login and role; Intra's email is ignored. `login` holds the uid, so staff and student profiles never collide on it. */
function saveProfile(env, uid, user, role) {
  return env.DB.prepare(
    `INSERT INTO profiles(uid, login, intra_login, role, approved, created_at)
     VALUES (?, ?, ?, ?, 1, ?)
     ON CONFLICT(uid) DO UPDATE SET
       intra_login = excluded.intra_login,
       role = excluded.role, approved = 1`
  ).bind(uid, uid, user.login.toLowerCase(), role, new Date().toISOString());
}
