// Staff record queries. No DOM access, so Node can test them.

import { hasEnded, isKeyMissed, isLateCancellation, isNoShow } from '../shared/rules.js';
import { formatMinute } from '../shared/time.js';

const STATUS_FILTERS = {
  all: () => true,
  active: (row, now) => !row.cancelled_at && !hasEnded(row, now),
  collected: row => Boolean(row.collected_at),
  noshow: isNoShow,
  past: (row, now) => !row.cancelled_at && hasEnded(row, now),
  cancelled: row => Boolean(row.cancelled_at)
};

const CSV_COLUMNS = {
  login: row => row.login,
  date: row => row.day,
  start: row => formatMinute(row.start),
  end: row => formatMinute(row.end),
  booked_at: row => row.created_at,
  notified_at: row => row.notified_at,
  collected_at: row => row.collected_at,
  collected_by: row => row.collector_login,
  cancelled_at: row => row.cancelled_at,
  cancelled_by: row => row.canceller_login,
  attendance: attendanceOutcome
};

/** `text` matches part of a login or date; an empty `day` matches every day. */
export function filterRecords(rows, { text = '', status = 'all', day = '' }, now) {
  const query = text.toLowerCase();
  return rows.filter(row =>
    (row.login.toLowerCase().includes(query) || row.day.includes(query))
    && (!day || row.day === day)
    && STATUS_FILTERS[status](row, now));
}

export function toCsv(rows, now) {
  const lines = [
    Object.keys(CSV_COLUMNS),
    ...rows.map(row => Object.values(CSV_COLUMNS).map(value => value(row, now)))
  ];
  return lines.map(cells => cells.map(csvCell).join(',')).join('\n');
}

function attendanceOutcome(row, now) {
  if (isNoShow(row, now)) return 'no-show';
  if (isLateCancellation(row)) return 'late cancellation';
  return isKeyMissed(row, now) ? row.attendance : '';
}

/** Map of student uid to { noShows, lateCancellations }. */
export function attendanceTotals(rows, now) {
  const totals = new Map();
  for (const row of rows) {
    const student = totals.get(row.uid) ?? { noShows: 0, lateCancellations: 0 };
    if (isNoShow(row, now)) student.noShows += 1;
    if (isLateCancellation(row)) student.lateCancellations += 1;
    totals.set(row.uid, student);
  }
  return totals;
}

/** A leading apostrophe stops spreadsheets from running a value as a formula. */
function csvCell(value) {
  const text = String(value ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""');
  return `"${text}"`;
}

/** The record with the latest key collection, or undefined. */
export const currentKeyHolder = rows => rows
  .filter(row => row.collected_at)
  .sort((a, b) => b.collected_at.localeCompare(a.collected_at))[0];
