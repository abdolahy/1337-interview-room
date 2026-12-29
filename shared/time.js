// Calendar days are 'YYYY-MM-DD' strings and times are minutes since midnight,
// both in campus time. Used by the Worker and by the browser.

// Morocco has been on GMT all year since 20 September 2026. Older Node.js and
// browser versions still place 'Africa/Casablanca' an hour ahead, so GMT is used
// directly. If Morocco's clocks change again, update this line.
export const CAMPUS_TIME_ZONE = 'UTC';

const campusFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAMPUS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

/** Current campus day and minute, e.g. { day: '2026-12-30', minute: 570 }. */
export function campusNow(date = new Date()) {
  const part = Object.fromEntries(campusFormat.formatToParts(date).map(p => [p.type, p.value]));
  return {
    day: `${part.year}-${part.month}-${part.day}`,
    minute: Number(part.hour) * 60 + Number(part.minute)
  };
}

/** Midday UTC keeps day arithmetic clear of clock changes. */
export const middayUtc = day => new Date(`${day}T12:00:00Z`);

export function shiftDay(day, count) {
  const date = middayUtc(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function isValidDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = middayUtc(day);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** 570 -> '09:30' */
export function formatMinute(minute) {
  const pad = n => String(n).padStart(2, '0');
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}
