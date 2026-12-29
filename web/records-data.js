// Staff record queries. No DOM access, so Node can test them.

import { hasEnded, releaseNoShows } from '../shared/rules.js';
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

/** The bookings on the staff calendar for the seven days from `firstDay`. */
export function bookingsInWeek(rows, firstDay, now) {
  const lastDay = shiftDay(firstDay, 6);
  const active = rows.filter(row => !row.cancelled_at && row.day >= firstDay && row.day <= lastDay);
  return releaseNoShows(active, now).rows;
}

/** A leading apostrophe stops spreadsheets from running a value as a formula. */
function csvCell(value) {
  const text = String(value ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""');
  return `"${text}"`;
}
