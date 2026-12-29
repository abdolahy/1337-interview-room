import assert from 'node:assert/strict';
import { ORIGIN, OWNER_EMAIL, cookiePair } from './helpers.js';

export const INTRA_ENV = {
  INTRA42_CLIENT_ID: 'mock_client',
  INTRA42_CLIENT_SECRET: 'mock_secret',
  INTRA42_REDIRECT_URI: `${ORIGIN}/auth/42/callback`,
  INITIAL_STAFF_EMAIL: OWNER_EMAIL
};
const CAMPUS = [{ name: '1337 Benguerir', country: 'Morocco' }];
export const STUDENT = {
  id: 42, login: 'samplelogin', email: 'student@example.invalid', kind: 'student', 'staff?': false, campus: CAMPUS
};
export const STAFF = {
  id: 44, login: 'bocalstaff', email: 'staff@example.invalid', kind: 'admin',
  'staff?': true, 'active?': true, campus: CAMPUS
};

/** Answers the two requests that the sign-in makes to 42 Intra. */
function mockIntra(t, user) {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://api.intra.42.fr/oauth/token') {
      assert.equal(options.body.get('client_secret'), 'mock_secret');
      return Response.json({ access_token: 'mock_access' });
    }
    assert.equal(url, 'https://api.intra.42.fr/v2/me');
    assert.equal(options.headers.authorization, 'Bearer mock_access');
    return Response.json(user);
  });
}

/** Goes through the whole sign-in: { location, headers } with the session, if any. */
export async function signIn(t, site, user, portal = 'student') {
  mockIntra(t, user);
  const start = await site.get(`/auth/42/start?role=${portal}`);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cookie = start.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const done = await site.get(`/auth/42/callback?code=mock&state=${state}`, { cookie });
  return {
    location: done.headers.get('location'),
    stateCookie: cookiePair(done, '__Host-reservation-state'),
    headers: { cookie: cookiePair(done, '__Host-reservation42'), 'x-room-portal': portal }
  };
}
