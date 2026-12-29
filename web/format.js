// Dates, times and statuses as people read them.

import { hasEnded } from '../shared/rules.js';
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

export const formatTimestamp = timestamp => timestampFormat.format(new Date(timestamp));

/** `tone` is the modifier class for the colours. */
export function reservationStatus(reservation, now) {
  if (reservation.cancelled_at) return { label: 'Cancelled', tone: 'bad' };
  if (hasEnded(reservation, now)) return { label: 'Past interview', tone: 'past' };
  return { label: 'Reserved', tone: '' };
}
