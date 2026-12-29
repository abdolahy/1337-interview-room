// Dates, times and statuses as people read them.

import { hasEnded, isKeyMissed, isLateCancellation, isNoShow, settings } from '../shared/rules.js';
import { CAMPUS_TIME_ZONE, middayUtc, shiftDay } from '../shared/time.js';

const timestampFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: CAMPUS_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true
});

export const formatDay = (day, options) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(middayUtc(day));

export function formatWeek(firstDay) {
  const format = day => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' }).format(middayUtc(day));
  return `${format(firstDay)} – ${format(shiftDay(firstDay, 6))}`;
}

/** Minutes since midnight as the Intra writes them, e.g. '6:00 am'. */
export function formatClock(minute) {
  const hour = Math.floor(minute / 60) % 24;
  const minutes = String(minute % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? 'am' : 'pm'}`;
}

export const formatRange = ({ start, end }) => `${formatClock(start)} – ${formatClock(end)}`;

export const formatTimestamp = timestamp =>
  timestamp ? timestampFormat.format(new Date(timestamp)) : '—';

const CORRECTED_STATUS = {
  attended: { label: 'Attended', tone: 'good' },
  excused: { label: 'Excused', tone: '' }
};

/** `tone` is the modifier class of the status badge. */
export function reservationStatus(reservation, now) {
  if (isLateCancellation(reservation)) return { label: 'Cancelled late', tone: 'bad' };
  if (reservation.cancelled_at) return { label: 'Cancelled', tone: 'bad' };
  if (isNoShow(reservation, now)) return { label: 'No-show', tone: 'bad' };
  if (isKeyMissed(reservation, now)) return CORRECTED_STATUS[reservation.attendance];
  const ended = hasEnded(reservation, now);
  if (settings.trackAttendance && reservation.collected_at) {
    return { label: ended ? 'Attended' : 'Key collected', tone: 'good' };
  }
  if (ended) return { label: 'Past interview', tone: '' };
  return { label: 'Reserved', tone: '' };
}
