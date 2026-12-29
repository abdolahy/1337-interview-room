// Accounts identified by the hosting platform, without 42 Intra sign-in.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOMORROW, addProfile, createSite, platformHeaders } from './helpers.js';

const student = platformHeaders('student');

test('an unauthenticated visitor must sign in', async t => {
  const site = createSite(t);
  assert.equal((await site.get('/api/session')).status, 401);
});

test('the session shows the campus date but no setup details', async t => {
  const site = createSite(t);
  const session = await (await site.get('/api/session', student)).json();
  assert.deepEqual(session, {
    me: null, provider: 'platform', today: '2026-06-15', minute: 720
  });
});

test('only an approved student can book', async t => {
  const site = createSite(t);
  const booking = { day: TOMORROW, start: 600, end: 645, agree: true };
  addProfile(site, { uid: 'waiting', approved: 0 });
  addProfile(site, { uid: 'student' });
  assert.equal((await site.post('/api/book', platformHeaders('waiting'), booking)).status, 403);
  assert.equal((await site.post('/api/book', student, booking)).status, 200);
});
