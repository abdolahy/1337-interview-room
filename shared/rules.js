// Room rules shared by the server, which enforces them, and the browser, which
// uses them to decide what to offer. `now` is always { day, minute } in campus time.

import { isValidDay } from './time.js';

export const SLOT_MINUTES = 15;
export const DAY_MINUTES = 24 * 60;

export function isValidRange(day, start, end) {
  return isValidDay(day)
    && Number.isInteger(start) && Number.isInteger(end)
    && start >= 0 && end <= DAY_MINUTES && end > start
    && start % SLOT_MINUTES === 0 && end % SLOT_MINUTES === 0;
}

/** Same-day bookings are not allowed. */
export const isBookableDay = (day, now) => day > now.day;

export const hasStarted = (reservation, now) =>
  reservation.day < now.day || (reservation.day === now.day && reservation.start <= now.minute);

export const hasEnded = (reservation, now) =>
  reservation.day < now.day || (reservation.day === now.day && reservation.end <= now.minute);

export const isCancellable = (reservation, now) =>
  !reservation.cancelled_at && !hasStarted(reservation, now);
