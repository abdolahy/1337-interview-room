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
