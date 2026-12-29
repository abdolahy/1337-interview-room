import { hasEnded, isNoShow, NO_SHOW_GRACE_MINUTES, settings } from '../shared/rules.js';
import { cancelButton, emptyState, pageIntro, statusBadge } from './components.js';
import { setContent } from './dom.js';
import { formatDay, formatRange, formatTimestamp, reservationStatus } from './format.js';
import { html } from './html.js';

const byTime = (a, b) => a.day.localeCompare(b.day) || a.start - b.start;

export function renderMyBookings(main, { mine, now }) {
  const isUpcoming = booking => !booking.cancelled_at && !hasEnded(booking, now);
  const upcoming = mine.filter(isUpcoming).sort(byTime);
  const history = mine.filter(booking => !isUpcoming(booking)).sort((a, b) => byTime(b, a));
  const cards = bookings => html`
    <div class="record-list">${bookings.map(booking => bookingCard(booking, now))}</div>`;

  setContent(main, html`
    ${pageIntro('My bookings')}
    <div class="columns">
    <section class="panel records-panel">
      <h2>Upcoming bookings</h2>
      ${upcoming.length
        ? cards(upcoming)
        : emptyState('No upcoming bookings', 'Select available time on the calendar.')}
    </section>
    <section class="panel records-panel">
      <h2>Reservation history</h2>
      ${history.length
        ? cards(history)
        : emptyState('No previous bookings', 'Completed and cancelled bookings will appear here.')}
    </section>
    </div>`);
}

// An agenda row as on the Intra: a solid date block, then the details.
function bookingCard(booking, now) {
  const { tone } = reservationStatus(booking, now);
  return html`
    <div class="agenda-row ${tone || (hasEnded(booking, now) && 'past')}">
      <div class="agenda-date">
        <b>${formatDay(booking.day, { day: 'numeric' })}</b>
        ${formatDay(booking.day, { month: 'long' })}
      </div>
      <div class="agenda-details">
        <strong>${formatRange(booking)}</strong>
        <small>${formatDay(booking.day, { weekday: 'long' })} · ${booking.end - booking.start} min</small>
        <small>Booked ${formatTimestamp(booking.created_at)}</small>
        ${settings.trackAttendance && booking.collected_at && html`<small>Key collected ${formatTimestamp(booking.collected_at)}</small>`}
        ${isNoShow(booking, now) && html`
          <small>The key was not collected within ${NO_SHOW_GRACE_MINUTES} minutes of the start.</small>`}
      </div>
      <div class="action-row">${statusBadge(booking, now)}${cancelButton(booking, now)}</div>
    </div>`;
}
