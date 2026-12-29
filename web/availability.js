import { DAY_MINUTES } from '../shared/rules.js';

/** The times of one day that no booking covers. The room is open all day. */
export function freeRanges(bookings) {
  const free = [];
  let from = 0;
  for (const { start, end } of [...bookings].sort((a, b) => a.start - b.start)) {
    if (start > from) free.push({ start: from, end: start });
    from = Math.max(from, end);
  }
  if (from < DAY_MINUTES) free.push({ start: from, end: DAY_MINUTES });
  return free;
}

/** The first free time of this length from `earliest` on, or `earliest` itself on a full day. */
export function firstFreeTime(bookings, earliest, duration) {
  const start = freeRanges(bookings)
    .map(range => ({ start: Math.max(range.start, earliest), end: range.end }))
    .find(range => range.end - range.start >= duration)?.start ?? earliest;
  return { start, end: start + duration };
}
