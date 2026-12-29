// Staff record queries. No DOM access, so Node can test them.

import { hasEnded } from '../shared/rules.js';
import { formatMinute, shiftDay } from '../shared/time.js';

const STATUS_FILTERS = {
  all: () => true,
  active: (row, now) => !row.cancelled_at && !hasEnded(row, now),
  cancelled: row => Boolean(row.cancelled_at)
};

const CSV_COLUMNS = {
  login: row => row.login,
  date: row => row.day,
  start: row => formatMinute(row.start),
  end: row => formatMinute(row.end),
  booked_at: row => row.created_at,
  cancelled_at: row => row.cancelled_at
};

/** `text` matches part of a login or date; an empty `day` matches every day. */
export function filterRecords(rows, { text = '', status = 'all', day = '' }, now) {
  const query = text.toLowerCase();
  return rows.filter(row =>
    (row.login.toLowerCase().includes(query) || row.day.includes(query))
    && (!day || row.day === day)
    && STATUS_FILTERS[status](row, now));
}

export function toCsv(rows) {
  const lines = [
    Object.keys(CSV_COLUMNS),
    ...rows.map(row => Object.values(CSV_COLUMNS).map(value => value(row)))
  ];
  return lines.map(cells => cells.map(csvCell).join(',')).join('\n');
}

/** The Intra login alone, without the note added to bookings made on Discord. */
export const intraLogin = row => row.login.split(' ')[0];

/**
 * Active bookings of the student that staff search for. A complete login finds
 * only that student; otherwise every login containing the text matches.
 */
export function findStudentBookings(rows, text) {
  const query = text.trim().toLowerCase();
  const active = rows.filter(row => !row.cancelled_at);
  const exact = active.filter(row => intraLogin(row).toLowerCase() === query);
  return exact.length ? exact : active.filter(row => intraLogin(row).toLowerCase().includes(query));
}

/** The next booking, or the most recent one when none is left. Expects the newest first. */
export const nearestBooking = (rows, now) => rows.findLast(row => !hasEnded(row, now)) ?? rows[0];

/** The bookings on the staff calendar for the seven days from `firstDay`. */
export function bookingsInWeek(rows, firstDay) {
  const lastDay = shiftDay(firstDay, 6);
  return rows.filter(row => !row.cancelled_at && row.day >= firstDay && row.day <= lastDay);
}

/** A leading apostrophe stops spreadsheets from running a value as a formula. */
function csvCell(value) {
  const text = String(value ?? '').replace(/^(?=[\t\r\n]|\s*[=+\-@])/, "'").replaceAll('"', '""');
  return `"${text}"`;
}
