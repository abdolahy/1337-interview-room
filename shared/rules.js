// Room rules shared by the server, which enforces them, and the browser, which
// uses them to decide what to offer. `now` is always { day, minute } in campus time.

import { isValidDay } from './time.js';

export const SLOT_MINUTES = 15;
export const DAY_MINUTES = 24 * 60;
export const KEY_LEAD_MINUTES = 30;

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
  !reservation.cancelled_at && !reservation.collected_at && !hasStarted(reservation, now);

/** The key can be handed over from 30 minutes before the start until the end. */
export const isKeyCollectable = (reservation, now) =>
  !reservation.cancelled_at && !reservation.collected_at && Boolean(reservation.notified_at)
  && reservation.day === now.day
  && now.minute >= Math.max(0, reservation.start - KEY_LEAD_MINUTES)
  && now.minute < reservation.end;
