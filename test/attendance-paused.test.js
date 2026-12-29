// The site as it runs now, with attendance paused. The other attendance tests turn it on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLateCancellation, isNoShow } from '../shared/rules.js';
import {
  BOOKED_EARLIER, NOON, TODAY,
  addProfile, addReservation, createSite, platformHeaders
} from './helpers.js';

const student = platformHeaders('student');

function createSiteWithUncollectedKey(t) {
  const site = createSite(t);
  addProfile(site, { uid: 'owner', login: 'owner' });
  addProfile(site, { uid: 'student', login: 'student' });
  addReservation(site, {
    id: 'started', uid: 'owner', day: TODAY, start: NOON - 60, end: NOON + 60, created_at: BOOKED_EARLIER
  });
  return site;
}

test('an uncollected key does not give up the time', async t => {
  const site = createSiteWithUncollectedKey(t);
  const { rows, open } = await (await site.get(`/api/calendar?from=${TODAY}`, student)).json();
  assert.deepEqual(rows, [{ day: TODAY, start: NOON - 60, end: NOON + 60, own_id: null }]);
  assert.deepEqual(open, []);
});

test('today cannot be booked', async t => {
  const site = createSiteWithUncollectedKey(t);
  const response = await site.post('/api/book', student, { day: TODAY, start: NOON, end: NOON + 30, agree: true });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /at least one calendar day/);
});

test('nobody is a no-show or a late cancellation', () => {
  const now = { day: '2026-06-16', minute: 0 };
  const booking = { uid: 'student', day: TODAY, start: 600, end: 660, created_at: BOOKED_EARLIER };
  assert.equal(isNoShow(booking, now), false);
  const cancelled = { ...booking, cancelled_at: `${TODAY}T09:00:00.000Z`, cancelled_by: 'student' };
  assert.equal(isLateCancellation(cancelled), false);
});
