// Browser modules that work without a page.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { freeRanges } from '../web/availability.js';
import { html } from '../web/html.js';
import { attendanceTotals, currentKeyHolder, filterRecords, toCsv } from '../web/records-data.js';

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
    id, day, uid: 'student', login: 'sample_student',
    start: 600, end: 660, created_at: '2026-06-01T09:00:00.000Z', notified_at: '2026-06-01T09:00:00.000Z',
    collected_at: null, collector_login: null, cancelled_at: null, cancelled_by: null,
    canceller_login: null, attendance: null, ...changes
  });
  const rows = [
    record('upcoming', '2026-06-16', { uid: 'other', login: 'Other_student' }),
    record('running', '2026-06-15', { end: 721, collected_at: '2026-06-15T09:00:00.000Z' }),
    record('just-ended', '2026-06-15', { end: 720 }),
    record('collected', '2026-06-10', { collected_at: '2026-06-10T09:00:00.000Z' }),
    record('late', '2026-06-10', { cancelled_at: '2026-06-10T07:00:00.000Z', cancelled_by: 'student' }),
    record('by-staff', '2026-06-10', { cancelled_at: '2026-06-10T07:00:00.000Z', cancelled_by: 'staff' }),
    record('excused', '2026-06-09', { attendance: 'excused' }),
    record('attended', '2026-06-08', { attendance: 'attended' }),
    record('missed', '2026-06-07')
  ];
  const idsFor = (filters = {}) =>
    filterRecords(rows, { text: '', status: 'all', day: '', ...filters }, now).map(row => row.id);

  test('are all shown without filters', () => {
    assert.deepEqual(idsFor(), rows.map(row => row.id));
  });

  test('can be filtered by status', () => {
    assert.deepEqual(idsFor({ status: 'active' }), ['upcoming', 'running']);
    assert.deepEqual(idsFor({ status: 'collected' }), ['running', 'collected']);
    assert.deepEqual(idsFor({ status: 'past' }), ['just-ended', 'collected', 'excused', 'attended', 'missed']);
    assert.deepEqual(idsFor({ status: 'cancelled' }), ['late', 'by-staff']);
    assert.deepEqual(idsFor({ status: 'noshow' }), ['just-ended', 'missed']);
  });

  test('can be searched by login, ignoring case, or by date', () => {
    assert.deepEqual(idsFor({ text: 'OTHER' }), ['upcoming']);
    assert.deepEqual(idsFor({ text: '06-10' }), ['collected', 'late', 'by-staff']);
  });

  test('can be combined with an exact day', () => {
    assert.deepEqual(idsFor({ day: '2026-06-10', status: 'collected' }), ['collected']);
  });

  test('name the most recent key holder', () => {
    assert.equal(currentKeyHolder(rows.toReversed()).id, 'running');
    assert.ok(!currentKeyHolder([rows[0]]));
  });

  test('count no-shows and late cancellations for each student', () => {
    const totals = attendanceTotals(rows, now);
    assert.deepEqual(totals.get('student'), { noShows: 2, lateCancellations: 1 });
    assert.deepEqual(totals.get('other'), { noShows: 0, lateCancellations: 0 });
  });

  test('export to CSV with a heading and one line per record', () => {
    const [heading, first, ...rest] = toCsv(rows, now).trim().split(/\r?\n/);
    assert.match(heading, /login.*date.*start.*end.*collected_by.*cancelled_by.*attendance"?$/);
    assert.match(first, /"Other_student".*"2026-06-16","10:00","11:00"/);
    assert.equal(rest.length, rows.length - 1);
  });

  test('export the attendance of each booking', () => {
    const lines = toCsv(rows, now).trim().split(/\r?\n/).slice(1);
    const attendance = lines.map(line => line.split(',').at(-1).replaceAll('"', ''));
    assert.deepEqual(attendance, [
      '', '', 'no-show', '', 'late cancellation', '', 'excused', 'attended', 'no-show'
    ]);
  });

  test('export quotes safely and never as a spreadsheet formula', () => {
    const csv = toCsv([record('a', '2026-06-16', { login: '=SUM(1)', collector_login: 'say "hi"' })], now);
    assert.match(csv, /"'=SUM\(1\)"/);
    assert.match(csv, /"say ""hi"""/);
  });
});
