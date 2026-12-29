import { bookableDayError, isValidRange } from '../../shared/rules.js';
import { isValidDay } from '../../shared/time.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** An optional first line such as 'hello @someone', or only the mention. */
const GREETING = /^(?:(?:hello|hi)(?:\s+<@[!&]?\d+>)?|<@[!&]?\d+>)$/i;

const EXAMPLE_LOGIN = 'yourlogin';
export const REQUEST_EXAMPLE = `${EXAMPLE_LOGIN}\n4:00pm -> 5:00pm\n1hr\n30 dec 2026`;

/** '4:00pm', '4pm' or '16:00' -> minutes since midnight, or null. */
function parseTime(text) {
  const match = text.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  const period = match[3];
  if (minute > 59) return null;
  if (period) {
    if (hour < 1 || hour > 12) return null;
    return (hour % 12 + (period === 'pm' ? 12 : 0)) * 60 + minute;
  }
  if (hour > 24 || (hour === 24 && minute !== 0)) return null;
  return hour * 60 + minute;
}

/** '2026-12-30', '30 dec 2026' or '30 dec' (its next occurrence) -> day, or null. */
function parseDate(text, today) {
  if (isValidDay(text)) return text;
  const match = text.toLowerCase().match(/^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2].slice(0, 3)) + 1;
  if (!month) return null;
  const inYear = year => {
    const day = `${year}-${String(month).padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    return isValidDay(day) ? day : null;
  };
  if (match[3]) return inYear(match[3]);
  const year = Number(today.slice(0, 4));
  const thisYear = inYear(year);
  return thisYear && thisYear >= today ? thisYear : inYear(year + 1);
}

/** '1hr', '45 min' or '1h 30m' -> minutes, or null. */
function parseDuration(text) {
  const match = text.toLowerCase()
    .match(/^(?:(\d+)\s*(?:hours?|hrs?|h)\s*)?(?:(\d+)\s*(?:minutes?|mins?|m))?$/);
  return match && Number(match[1] || 0) * 60 + Number(match[2] || 0);
}

/** Reads the four-line request: { login, day, start, end } or { error }. */
export function parseRequest(text, now) {
  const lines = text.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (GREETING.test(lines[0] || '')) lines.shift();
  if (lines.length !== 4) {
    return { error: `Write four lines: your login, the time, how long and the date. Like this:\n${REQUEST_EXAMPLE}` };
  }
  const [login, range, duration, date] = lines;
  const times = range.split(/\s*(?:->|→|–|—|\s-\s)\s*/);
  const [start, end] = times.length === 2 ? times.map(parseTime) : [null, null];
  const day = parseDate(date, now.day);

  if (login === EXAMPLE_LOGIN) return { error: `Replace "${EXAMPLE_LOGIN}" with your own Intra login.` };
  if (!/^[a-z][a-z0-9_-]{1,19}$/.test(login)) return { error: 'That does not look like an Intra login.' };
  if (!day) return { error: 'I could not read the date. Write it like 30 dec 2026 or 2026-12-30.' };
  const dayError = bookableDayError(day, now);
  if (dayError) return { error: dayError };
  if (!isValidRange(day, start, end)) {
    return { error: 'Use steps of 15 minutes, with the end after the start.' };
  }
  if (parseDuration(duration) !== end - start) {
    return { error: 'The duration does not match the times.' };
  }
  return { login, day, start, end };
}
