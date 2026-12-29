// Room rules shared by the server, which enforces them, and the browser, which
// uses them to decide what to offer. `now` is always { day, minute } in campus time.

import { campusNow, isValidDay } from './time.js';

export const SLOT_MINUTES = 15;
export const DAY_MINUTES = 24 * 60;
export const KEY_LEAD_MINUTES = 30;
/**
 * Attendance is paused: staff do not record keys on the site, so nobody can be a
 * no-show or a late cancellation, and today is never bookable. Setting this to true
 * restores those rules; the staff page then needs a way to record collected keys.
 */
export const settings = { trackAttendance: false };

/** Uncollected for this long after the start, a booking counts as a no-show. */
export const NO_SHOW_GRACE_MINUTES = 15;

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

/** Nobody collected the key in time. Staff can correct these bookings. */
export const isKeyMissed = (reservation, now) =>
  settings.trackAttendance && !reservation.cancelled_at && !reservation.collected_at
  && (reservation.day < now.day
    || (reservation.day === now.day && now.minute >= reservation.start + NO_SHOW_GRACE_MINUTES));

/** Collecting the key late, or a staff correction, clears a no-show. */
export const isNoShow = (reservation, now) =>
  isKeyMissed(reservation, now) && !reservation.attendance;

/**
 * Cancelled by the student on the interview day, when it is too late for others to
 * plan for the time. Same-day bookings of released time are exempt.
 */
export const isLateCancellation = reservation =>
  settings.trackAttendance && Boolean(reservation.cancelled_at)
  && reservation.cancelled_by === reservation.uid
  && campusNow(new Date(reservation.created_at)).day < reservation.day
  && campusNow(new Date(reservation.cancelled_at)).day >= reservation.day;

/** Today's no-show, excused or not, gives up the rest of its time. */
const isReleased = (reservation, now) =>
  reservation.day === now.day && isKeyMissed(reservation, now) && reservation.attendance !== 'attended';

/**
 * Takes active bookings and returns `rows`, cut short where their time was given
 * up, and `open`, the ranges of today that can be booked right now.
 */
export function releaseNoShows(reservations, now) {
  const nextSlot = Math.ceil(now.minute / SLOT_MINUTES) * SLOT_MINUTES;

  // Only a booking of released time can start inside another booking.
  const rows = reservations.map(row => {
    const replacements = reservations
      .filter(r => r.day === row.day && r.start > row.start && r.start < row.end)
      .map(r => r.start);
    return { ...row, end: Math.min(row.end, ...replacements, isReleased(row, now) ? nextSlot : row.end) };
  });

  const released = reservations.filter(r => isReleased(r, now));
  const taken = reservations.filter(r => r.day === now.day && !isReleased(r, now));
  const open = released
    // A replacement that was missed too lies inside the first no-show.
    .filter(r => !released.some(other => other.start < r.start && other.end >= r.end))
    .flatMap(r => subtractRanges({ start: nextSlot, end: r.end }, taken))
    .map(range => ({ day: now.day, ...range }));
  return { rows, open };
}

/** The parts of `range` that no booking in `taken` covers. */
export function subtractRanges(range, taken) {
  const free = [];
  let from = range.start;
  for (const { start, end } of [...taken].sort((a, b) => a.start - b.start)) {
    if (start > from) free.push({ start: from, end: Math.min(start, range.end) });
    from = Math.max(from, end);
    if (from >= range.end) return free;
  }
  if (from < range.end) free.push({ start: from, end: range.end });
  return free;
}
