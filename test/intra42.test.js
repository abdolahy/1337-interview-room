import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INTRA_ENV, STAFF, STUDENT, signIn } from './intra42-helpers.js';
import {
  addProfile, OWNER, TODAY, TOMORROW, cookiePair, createSite, platformHeaders, setCampusTime
} from './helpers.js';

const PARIS = [{ name: 'Paris', country: 'France' }];
const BOOKING = { day: TOMORROW, start: 600, end: 645, agree: true };
const OWNER_IN_STAFF_PORTAL = { ...OWNER, 'x-room-portal': 'staff' };

test('sign-in redirects to 42 Intra with a random state and the public scope', async t => {
  const site = createSite(t, INTRA_ENV);
  const response = await site.get('/auth/42/start');
  const target = new URL(response.headers.get('location'));
  assert.equal(response.status, 303);
  assert.equal(target.origin, 'https://api.intra.42.fr');
  assert.equal(target.searchParams.get('scope'), 'public');
  assert.match(target.searchParams.get('state'), /^[a-f0-9]{64}$/);
});

test('a callback without the matching state cookie is rejected', async t => {
  const site = createSite(t, INTRA_ENV);
  const start = await site.get('/auth/42/start');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const response = await site.get(`/auth/42/callback?code=mock&state=${state}`);
  assert.equal(response.headers.get('location'), '/?auth_error=invalid_state');
});

test('sign-in reports when 42 Intra is not configured', async t => {
  const site = createSite(t);
  const response = await site.get('/auth/42/start');
  assert.equal(response.headers.get('location'), '/?auth_error=not_configured');
});

test('sign-in reports when 42 Intra refuses the code', async t => {
  const site = createSite(t, INTRA_ENV);
  const start = await site.get('/auth/42/start');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cookie = cookiePair(start, '__Host-reservation-state');
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 401 }));
  const response = await site.get(`/auth/42/callback?code=mock&state=${state}`, { cookie });
  assert.equal(response.headers.get('location'), '/?auth_error=token_failed');
});

test('a campus student is approved automatically and can book', async t => {
  const site = createSite(t, INTRA_ENV);
  const student = await signIn(t, site, STUDENT);
  assert.equal(student.location, '/');

  const { me, provider } = await (await site.get('/api/session', student.headers)).json();
  assert.deepEqual([me.login, me.role, me.approved, provider], ['samplelogin', 'student', 1, '42']);
  assert.equal((await site.post('/api/book', student.headers, BOOKING)).status, 200);
  assert.equal((await site.post('/api/book', student.headers, { ...BOOKING, day: TODAY })).status, 400);
});

test('a student session opens neither staff records nor the staff portal', async t => {
  const site = createSite(t, INTRA_ENV);
  const { headers } = await signIn(t, site, STUDENT);
  assert.equal((await site.get('/api/staff', headers)).status, 403);
  assert.equal((await site.get('/api/staff', { ...headers, 'x-room-portal': 'staff' })).status, 401);
});

test('campus staff need no invitation and cannot book', async t => {
  const site = createSite(t, INTRA_ENV);
  const staff = await signIn(t, site, STAFF, 'staff');
  assert.equal(staff.location, '/staff');

  const { me } = await (await site.get('/api/session', staff.headers)).json();
  assert.deepEqual([me.role, me.approved], ['staff', 1]);
  assert.equal((await site.get('/api/staff', staff.headers)).status, 200);
  assert.equal((await site.post('/api/book', staff.headers, BOOKING)).status, 403);
});

test('a student cannot sign in through the staff page', async t => {
  const site = createSite(t, INTRA_ENV);
  const { location } = await signIn(t, site, STUDENT, 'staff');
  assert.equal(location, '/?auth_error=staff_required');
});

test('people from other campuses and inactive accounts are rejected', async t => {
  const site = createSite(t, INTRA_ENV);
  const attempts = [
    [{ ...STUDENT, campus: PARIS }, 'student'],
    [{ ...STAFF, campus: PARIS }, 'staff'],
    [{ ...STUDENT, 'active?': false }, 'student']
  ];
  for (const [user, portal] of attempts) {
    assert.equal((await signIn(t, site, user, portal)).location, '/?auth_error=campus_required');
  }
});

test('only the campus that Intra marks as their own counts', async t => {
  const site = createSite(t, INTRA_ENV);
  const campus = [{ id: 1, name: 'Paris', country: 'France' }, { id: 2, name: 'Benguerir', country: 'Morocco' }];
  const from = id => ({ ...STUDENT, campus, campus_users: campus.map(c => ({ campus_id: c.id, is_primary: c.id === id })) });
  assert.equal((await signIn(t, site, from(1))).location, '/?auth_error=campus_required');
  assert.equal((await signIn(t, site, from(2))).location, '/');
});

test('sign-in can be limited to some 1337 campuses', async t => {
  const site = createSite(t, { ...INTRA_ENV, INTRA42_CAMPUSES: 'Tétouan, khouribga' });
  const from = name => ({ ...STUDENT, campus: [{ name, country: 'Morocco' }] });
  assert.equal((await signIn(t, site, from('Tetouan'))).location, '/');
  assert.equal((await signIn(t, site, from('Benguerir'))).location, '/?auth_error=campus_required');
});

test('a sign-in link works once and only in the browser that started it', async t => {
  const site = createSite(t, INTRA_ENV);
  const start = await site.get('/auth/42/start');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const otherBrowser = { cookie: `__Host-reservation-state=${'b'.repeat(64)}` };
  const response = await site.get(`/auth/42/callback?code=mock&state=${state}`, otherBrowser);
  assert.equal(response.headers.get('location'), '/?auth_error=invalid_state');

  const done = await signIn(t, site, STUDENT);
  assert.equal(done.stateCookie, '__Host-reservation-state=');
});

test('a former staff member loses staff access at the next sign-in', async t => {
  const site = createSite(t, INTRA_ENV);
  const before = await signIn(t, site, STAFF, 'staff');
  await signIn(t, site, { ...STAFF, 'staff?': false, kind: 'student' });
  assert.equal((await site.get('/api/staff', before.headers)).status, 401);
});

test('only the exact staff flag gives staff access', async t => {
  const site = createSite(t, INTRA_ENV);
  for (const flag of ['true', 1, {}, null]) {
    const { location } = await signIn(t, site, { ...STUDENT, 'staff?': flag }, 'staff');
    assert.equal(location, '/?auth_error=staff_required');
  }
});

test('a platform identity without 42 sign-in cannot act as a student', async t => {
  const site = createSite(t, INTRA_ENV);
  const visitor = { ...platformHeaders('visitor'), 'x-room-portal': 'staff' };
  assert.equal((await site.get('/api/session')).status, 401);
  assert.equal((await site.get('/api/session', OWNER)).status, 401);
  assert.equal((await site.get(`/api/calendar?from=${TODAY}`, visitor)).status, 403);

  addProfile(site, { uid: 'owner', role: 'staff' });
  assert.equal((await site.post('/api/book', OWNER_IN_STAFF_PORTAL, BOOKING)).status, 403);
});

test('a staff profile and a 42 student may share the same login', async t => {
  const site = createSite(t, INTRA_ENV);
  addProfile(site, { uid: 'owner', login: STUDENT.login, role: 'staff' });
  const student = await signIn(t, site, STUDENT);
  const roleOf = async headers => (await (await site.get('/api/session', headers)).json()).me.role;
  assert.equal(await roleOf(student.headers), 'student');
  assert.equal(await roleOf(OWNER_IN_STAFF_PORTAL), 'staff');
});

test('signing out ends the session', async t => {
  const site = createSite(t, INTRA_ENV);
  const { headers } = await signIn(t, site, STUDENT);
  assert.equal((await site.post('/auth/42/logout', headers)).status, 204);
  assert.equal((await site.get('/api/session', headers)).status, 401);
});

test('another website cannot sign a user out', async t => {
  const site = createSite(t, INTRA_ENV);
  const { headers } = await signIn(t, site, STUDENT);
  const response = await site.post('/auth/42/logout', { ...headers, origin: 'https://evil.test' });
  assert.equal(response.status, 403);
  assert.equal((await site.get('/api/session', headers)).status, 200);
});

test('a session expires after twelve hours', async t => {
  const site = createSite(t, INTRA_ENV);
  const { headers } = await signIn(t, site, STUDENT);
  setCampusTime(t, TODAY, 1439);
  assert.equal((await site.get('/api/session', headers)).status, 200);
  setCampusTime(t, TOMORROW, 0);
  assert.equal((await site.get('/api/session', headers)).status, 401);
});

test('the email that Intra sends is neither stored nor returned', async t => {
  const site = createSite(t, INTRA_ENV);
  const { headers } = await signIn(t, site, STUDENT);
  assert.doesNotMatch(JSON.stringify(site.sqlite.prepare('SELECT * FROM profiles').all()), /@/);
  assert.doesNotMatch(await (await site.get('/api/session', headers)).text(), /email|@/);
});
