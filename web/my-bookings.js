import { hasEnded } from '../shared/rules.js';
import { bookButton, cancelButton, emptyState, pageIntro } from './components.js';
import { setContent } from './dom.js';
import { formatDay, formatRange, formatTimestamp } from './format.js';
import { html } from './html.js';

const byTime = (a, b) => a.day.localeCompare(b.day) || a.start - b.start;

export function renderMyBookings(main, { mine, now }) {
  // The server leaves out ended bookings, but one can end while the page is open.
  const upcoming = mine.filter(booking => !hasEnded(booking, now)).sort(byTime);
  setContent(main, html`
    ${pageIntro('My bookings')}
    <section class="records-panel">
      ${upcoming.length
        ? html`<div class="record-list">${upcoming.map(booking => bookingRow(booking, now))}</div>`
        : emptyState('You have no bookings', 'Pick a free time on the calendar, or use the button.', bookButton)}
    </section>`);
}

function bookingRow(booking, now) {
  return html`
    <div class="booking-row">
      <div class="booking-details">
        <strong>${formatDay(booking.day, { weekday: 'long', day: 'numeric', month: 'long' })}</strong>
        <div>${formatRange(booking)}</div>
        <small>Booked on ${formatTimestamp(booking.created_at)}</small>
      </div>
      ${cancelButton(booking, now)}
    </div>`;
}
