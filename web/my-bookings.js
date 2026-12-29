import { hasEnded } from '../shared/rules.js';
import { cancelButton, emptyState, pageIntro, statusBadge } from './components.js';
import { setContent } from './dom.js';
import { formatDay, formatRange, formatTimestamp, reservationStatus } from './format.js';
import { html } from './html.js';

const byTime = (a, b) => a.day.localeCompare(b.day) || a.start - b.start;

export function renderMyBookings(main, { mine, now }) {
  // The server leaves out ended bookings, but one can end while the page is open.
  const upcoming = mine.filter(booking => !hasEnded(booking, now)).sort(byTime);
  setContent(main, html`
    ${pageIntro('My bookings')}
    <section class="panel records-panel">
      <h2>Upcoming bookings</h2>
      ${upcoming.length
        ? html`<div class="record-list">${upcoming.map(booking => bookingCard(booking, now))}</div>`
        : emptyState('No upcoming bookings', 'Select available time on the calendar.')}
    </section>`);
}

// An agenda row as on the Intra: a solid date block, then the details.
function bookingCard(booking, now) {
  const { label, tone } = reservationStatus(booking, now);
  return html`
    <div class="agenda-row ${tone}">
      <div class="agenda-date">
        <b>${formatDay(booking.day, { day: 'numeric' })}</b>
        ${formatDay(booking.day, { month: 'long' })}
      </div>
      <div class="agenda-details">
        <strong>${formatRange(booking)}</strong>
        <small>${formatDay(booking.day, { weekday: 'long' })} · ${booking.end - booking.start} min</small>
        <small>Booked ${formatTimestamp(booking.created_at)}</small>
      </div>
      <div class="action-row">${statusBadge(label, tone)}${cancelButton(booking, now)}</div>
    </div>`;
}
