// Room rules shared by the server, which enforces them, and the browser, which
// uses them to decide what to offer. `now` is always { day, minute } in campus time.

import { isValidDay, shiftDay } from './time.js';

export const SLOT_MINUTES = 15;
export const DAY_MINUTES = 24 * 60;
export const MAX_DAYS_AHEAD = 365;

export function isValidRange(day, start, end) {
  return isValidDay(day)
    && Number.isInteger(start) && Number.isInteger(end)
    && start >= 0 && end <= DAY_MINUTES && end > start
    && start % SLOT_MINUTES === 0 && end % SLOT_MINUTES === 0;
}

/** Why the room cannot be booked on this day, or null when it can. */
export function bookableDayError(day, now) {
  if (day <= now.day) return 'Book at least one calendar day before the interview.';
  if (day > shiftDay(now.day, MAX_DAYS_AHEAD)) return 'Bookings open one year ahead. Choose an earlier date.';
  return null;
}

export const isBookableDay = (day, now) => bookableDayError(day, now) === null;

export const hasStarted = (reservation, now) =>
  reservation.day < now.day || (reservation.day === now.day && reservation.start <= now.minute);

export const hasEnded = (reservation, now) =>
  reservation.day < now.day || (reservation.day === now.day && reservation.end <= now.minute);

export const isCancellable = (reservation, now) =>
  !reservation.cancelled_at && !hasStarted(reservation, now);

export const REMINDER_MINUTES = 30;

/** From 30 minutes before the start, which is the previous day for a 00:15 interview, until the start. */
export function isReminderDue({ day, start }, now) {
  const dueDay = start < REMINDER_MINUTES ? shiftDay(day, -1) : day;
  const dueMinute = (start - REMINDER_MINUTES + DAY_MINUTES) % DAY_MINUTES;
  return !hasStarted({ day, start }, now)
    && (now.day > dueDay || (now.day === dueDay && now.minute >= dueMinute));
}
