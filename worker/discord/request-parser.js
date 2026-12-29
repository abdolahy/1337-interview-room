import { bookableDayError, isValidRange } from '../../shared/rules.js';
import { isValidDay } from '../../shared/time.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** An optional first line such as 'hello @someone', or only the mention. */
const GREETING = /^(?:(?:hello|hi)(?:\s+<@[!&]?\d+>)?|<@[!&]?\d+>)$/i;

const EXAMPLE_LOGIN = 'yourlogin';
/** For a student whose 42 account is connected. */
export const CONNECTED_EXAMPLE = '4:00pm -> 5:00pm\n1hr\n30 dec 2026';
export const REQUEST_EXAMPLE = `${EXAMPLE_LOGIN}\n${CONNECTED_EXAMPLE}`;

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

/**
 * Reads the four-line request: { login, day, start, end } or { error }. A student with
 * a `connectedLogin` can leave out the login line, and cannot book under another login.
 */
export function parseRequest(text, now, connectedLogin = null) {
  const lines = text.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (GREETING.test(lines[0] || '')) lines.shift();
  if (connectedLogin) {
    if (lines.length === 3) lines.unshift(connectedLogin);
    if (lines.length !== 4) return { error: `Use three lines: time range, duration, date. Example:\n${CONNECTED_EXAMPLE}` };
    if (lines[0].toLowerCase() !== connectedLogin) return { error: `You are connected as ${connectedLogin}, so you can only book as ${connectedLogin}.` };
    lines[0] = connectedLogin;
  }
  if (lines.length !== 4) {
    return { error: `Use four lines: Intra login, time range, duration, date. Example:\n${REQUEST_EXAMPLE}` };
  }
  const [login, range, duration, date] = lines;
  const times = range.split(/\s*(?:->|→|–|—|\s-\s)\s*/);
  const [start, end] = times.length === 2 ? times.map(parseTime) : [null, null];
  const day = parseDate(date, now.day);

  if (!connectedLogin && login === EXAMPLE_LOGIN) return { error: `Replace "${EXAMPLE_LOGIN}" with your own Intra login.` };
  if (!connectedLogin && !/^[a-z][a-z0-9_-]{1,19}$/.test(login)) return { error: 'Enter your own valid Intra login.' };
  if (!day) return { error: 'Enter a valid date, e.g. 30 dec 2026 or 2026-12-30.' };
  const dayError = bookableDayError(day, now);
  if (dayError) return { error: dayError };
  if (!isValidRange(day, start, end)) {
    return { error: 'Choose a valid range in 15-minute increments, with the end after the start.' };
  }
  if (parseDuration(duration) !== end - start) {
    return { error: 'The stated duration must match the time range.' };
  }
  return { login, day, start, end };
}
