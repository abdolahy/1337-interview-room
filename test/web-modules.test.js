// Browser modules that work without a page.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { firstFreeTime, freeRanges } from '../web/availability.js';
import { html } from '../web/html.js';
import { bookingsInWeek, filterRecords, findStudentBookings, nearestBooking, toCsv } from '../web/records-data.js';

describe('html templates', () => {
  test('escape inserted text', () => {
    const name = `<img src=x onerror="alert('1')"> & co`;
    const markup = String(html`<p title="${name}">${name}</p>`);
    assert.doesNotMatch(markup, /<img|"alert|'1'/);
    assert.match(markup, /&lt;img/);
    assert.match(markup, /&amp; co/);
  });

  test('keep nested templates as markup', () => {
    assert.equal(String(html`<p>${html`<b>${'<'}</b>`}</p>`), '<p><b>&lt;</b></p>');
  });

  test('join lists without separators and still escape their text', () => {
    const items = ['a', '<'].map(item => html`<li>${item}</li>`);
    assert.equal(String(html`<ul>${items}</ul>`), '<ul><li>a</li><li>&lt;</li></ul>');
    assert.equal(String(html`${['<', '>']}`), '&lt;&gt;');
  });

  test('show zero but leave out missing values', () => {
    assert.equal(String(html`${0}${null}${undefined}${false}`), '0');
  });
});

describe('free time ranges', () => {
  test('cover the whole day when nothing is booked', () => {
    assert.deepEqual(freeRanges([]), [{ start: 0, end: 1440 }]);
  });

  test('are the gaps between bookings, in any order', () => {
    const bookings = [{ start: 840, end: 900 }, { start: 600, end: 645 }, { start: 645, end: 660 }];
    assert.deepEqual(freeRanges(bookings), [
      { start: 0, end: 600 }, { start: 660, end: 840 }, { start: 900, end: 1440 }
    ]);
  });

  test('leave out bookings at the edges of the day', () => {
    const edges = [{ start: 0, end: 60 }, { start: 1380, end: 1440 }];
    assert.deepEqual(freeRanges(edges), [{ start: 60, end: 1380 }]);
    assert.deepEqual(freeRanges([{ start: 0, end: 1440 }]), []);
  });
});

describe('staff records', () => {
  const now = { day: '2026-06-15', minute: 720 };
  const record = (id, day, changes = {}) => ({
    id, day, login: 'sample_student', start: 600, end: 660,
    created_at: '2026-06-01T09:00:00.000Z', cancelled_at: null, ...changes
  });
  const rows = [
    record('upcoming', '2026-06-16', { login: 'Other_student' }),
    record('running', '2026-06-15', { end: 721 }),
    record('just-ended', '2026-06-15', { end: 720 }),
    record('past', '2026-06-10'),
    record('cancelled', '2026-06-10', { cancelled_at: '2026-06-09T07:00:00.000Z' }),
    record('first-day', '2026-06-08'),
    record('week-before', '2026-06-07')
  ];
  const idsFor = (filters = {}) =>
    filterRecords(rows, { text: '', status: 'all', day: '', ...filters }, now).map(row => row.id);

  test('are all shown without filters', () => {
    assert.deepEqual(idsFor(), rows.map(row => row.id));
  });

  test('can be filtered by status', () => {
    assert.deepEqual(idsFor({ status: 'active' }), ['upcoming', 'running']);
    assert.deepEqual(idsFor({ status: 'cancelled' }), ['cancelled']);
  });

  test('can be searched by login, ignoring case, or by date', () => {
    assert.deepEqual(idsFor({ text: 'OTHER' }), ['upcoming']);
    assert.deepEqual(idsFor({ text: '06-10' }), ['past', 'cancelled']);
  });

  test('can be combined with an exact day', () => {
    assert.deepEqual(idsFor({ day: '2026-06-10', status: 'cancelled' }), ['cancelled']);
  });

  test('fill the staff calendar with one week of active bookings and their logins', () => {
    const week = bookingsInWeek(rows, '2026-06-08');
    assert.deepEqual(week.map(row => row.id), ['past', 'first-day']);
    assert.ok(week.every(row => row.login === 'sample_student'));
    assert.deepEqual(bookingsInWeek(rows, '2026-06-15').map(row => row.id), ['upcoming', 'running', 'just-ended']);
  });

  test('of one student can be found by login, without cancelled ones', () => {
    const find = text => findStudentBookings(rows, text).map(row => row.id);
    assert.deepEqual(find(' other_STUDENT '), ['upcoming']);
    assert.deepEqual(find('sample'), ['running', 'just-ended', 'past', 'first-day', 'week-before']);
    assert.deepEqual(find('nobody'), []);
    assert.equal(find('').length, rows.length - 1);
  });

  test('of a complete login leave out longer logins but include Discord bookings', () => {
    const similar = [
      record('web', '2026-06-16', { login: 'samplelogin' }),
      record('discord', '2026-06-16', { login: 'samplelogin (Discord, unverified)' }),
      record('longer', '2026-06-16', { login: 'samplelogin2' })
    ];
    assert.deepEqual(findStudentBookings(similar, 'samplelogin').map(row => row.id), ['web', 'discord']);
    assert.equal(findStudentBookings(similar, 'samplelog').length, 3);
  });

  test('of a student lead to the next one, or the latest when all have passed', () => {
    const later = record('later', '2026-06-20');
    assert.equal(nearestBooking([later, ...rows], now).id, 'running');
    assert.equal(nearestBooking(rows.slice(2), now).id, 'just-ended');
  });

  test('export to CSV with a heading and one line per record', () => {
    const [heading, first, ...rest] = toCsv(rows).trim().split(/\r?\n/);
    assert.match(heading, /^"login","date","start","end","booked_at","cancelled_at"$/);
    assert.match(first, /"Other_student".*"2026-06-16","10:00","11:00"/);
    assert.equal(rest.length, rows.length - 1);
  });

  test('export quotes safely and never as a spreadsheet formula', () => {
    const csv = toCsv([record('a', '2026-06-16', { login: '=SUM(1)' }), record('b', '2026-06-16', { login: 'say "hi"' })]);
    assert.match(csv, /"'=SUM\(1\)"/);
    assert.match(csv, /"say ""hi"""/);
  });
});

test('the booking form offers the first free time that is long enough', () => {
  const nine = 9 * 60;
  assert.deepEqual(firstFreeTime([], nine, 45), { start: 540, end: 585 });
  const taken = [{ start: 600, end: 660 }, { start: 540, end: 570 }];
  assert.deepEqual(firstFreeTime(taken, nine, 45), { start: 660, end: 705 });
  assert.deepEqual(firstFreeTime([{ start: 0, end: 1440 }], nine, 45), { start: 540, end: 585 });
});
