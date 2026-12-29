// Dates, times and statuses as people read them.

import { hasEnded, isKeyMissed, isLateCancellation, isNoShow } from '../shared/rules.js';
import { CAMPUS_TIME_ZONE, formatMinute, middayUtc, shiftDay } from '../shared/time.js';

const timestampFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: CAMPUS_TIME_ZONE,
  dateStyle: 'medium',
  timeStyle: 'short'
});

export const formatDay = (day, options) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(middayUtc(day));

export function formatWeek(firstDay) {
  const first = formatDay(firstDay, { day: 'numeric', month: 'short' });
  const last = formatDay(shiftDay(firstDay, 6), { day: 'numeric', month: 'short', year: 'numeric' });
  return `${first} – ${last}`;
}

export const formatRange = ({ start, end }) => `${formatMinute(start)}–${formatMinute(end)}`;

export const formatTimestamp = timestamp =>
  timestamp ? timestampFormat.format(new Date(timestamp)) : '—';

/** Current campus offset, e.g. 'UTC+1'. */
export function campusOffset() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: CAMPUS_TIME_ZONE,
    timeZoneName: 'shortOffset'
  }).formatToParts(new Date());
  return parts.find(part => part.type === 'timeZoneName').value.replace('GMT', 'UTC');
}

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
  if (hasEnded(reservation, now)) return { label: 'Past interview', tone: '' };
  if (reservation.collected_at) return { label: 'Key collected', tone: 'good' };
  return { label: 'Reserved', tone: '' };
}
