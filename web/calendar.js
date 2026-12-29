import { isBookableDay, isCancellable, SLOT_MINUTES } from '../shared/rules.js';
import { middayUtc, shiftDay } from '../shared/time.js';
import { freeRanges } from './availability.js';
import { pageIntro } from './components.js';
import { DISCORD_APP_ID, IS_STAFF_PORTAL } from './config.js';
import { byId, setContent } from './dom.js';
import { formatClock, formatDay, formatRange, formatWeek } from './format.js';
import { html } from './html.js';
import { icon } from './icons.js';
import { bookingsInWeek, findStudentBookings, intraLogin } from './records-data.js';

// Pixels per slot. The styles receive it as --slot-height.
export const SLOT_HEIGHT = 15;
// Shorter blocks have room for one line of text only.
const TWO_LINE_MINUTES = 30;
const FIRST_VISIBLE_MINUTE = 8 * 60;

const HINT = IS_STAFF_PORTAL
  ? 'Each booking shows who reserved it. Use the arrows to see past and future weeks. Times are in Casablanca time.'
  : 'Drag over free time to book it. Shaded days cannot be booked. Times are in Casablanca time.';

const toPixels = minutes => minutes / SLOT_MINUTES * SLOT_HEIGHT;

/** The Monday of the week that contains `day`. */
export const weekStart = day => shiftDay(day, -((middayUtc(day).getUTCDay() + 6) % 7));

export function renderCalendar(main, state) {
  setContent(main, html`
    ${pageIntro('Room calendar')}
    <div id="calendar-notice"></div>
    <section class="panel calendar-panel">
      <div class="calendar-head">
        ${IS_STAFF_PORTAL
          ? studentSearch(state)
          : studentButtons}
        <h2 id="calendar-week"></h2>
        <div class="controls" id="calendar-controls"></div>
      </div>
      <div class="search-results" id="search-results" aria-live="polite"></div>
      <div class="calendar-scroll" id="calendar-scroll"></div>
      <div class="hint">${HINT}</div>
    </section>`);
  updateCalendar(state);
  byId('calendar-scroll').scrollTop = toPixels(FIRST_VISIBLE_MINUTE);
}

/** Updates the data only, leaving the search box and the scroll position alone. */
export function updateCalendar({ me, now, week, bookings, mine, records, filters }) {
  const found = IS_STAFF_PORTAL ? findStudentBookings(records, filters.student) : [];
  const shown = IS_STAFF_PORTAL ? bookingsInWeek(found, week) : bookings;
  setContent(byId('calendar-notice'), html`${!me.approved && html`
    <div class="banner">Your Intra login is awaiting Bocal approval. You can browse the schedule while you wait.</div>`}`);
  setContent(byId('calendar-week'), formatWeek(week));
  setContent(byId('calendar-controls'), weekControls(week, now));
  setContent(byId('search-results'), html`${filters.student.trim() && searchResults(found, week)}`);
  setContent(byId('calendar-scroll'), calendarGrid(week, shown, mine, now));
}

/** Scrolls the calendar, but not the page, to a booking in the week shown. */
export function scrollToBooking({ day, start }) {
  const scroller = byId('calendar-scroll');
  const target = scroller?.querySelector(`[data-day="${day}"] [data-start="${start}"]`);
  if (!target) return;
  const outer = scroller.getBoundingClientRect();
  const inner = target.getBoundingClientRect();
  scroller.scrollBy(
    inner.left - outer.left - (outer.width - inner.width) / 2,
    inner.top - outer.top - (outer.height - inner.height) / 2
  );
}

const studentButtons = html`
  <div class="calendar-actions">
    <button type="button" class="secondary" data-action="reserve">Reserve the room</button>
    ${DISCORD_APP_ID && html`
      <button type="button" class="secondary" data-action="show-discord">${icon('chat')}Add to Discord</button>`}
  </div>`;

const uniqueLogins = rows => [...new Set(rows.map(intraLogin))].sort();

const studentSearch = ({ records, filters }) => html`
  <input type="search" class="student-search" data-filter="student" list="student-logins" autocomplete="off"
    aria-label="Search for a student by Intra login" placeholder="Search for a student" value="${filters.student}">
  <datalist id="student-logins">${uniqueLogins(records).map(login => html`<option value="${login}"></option>`)}</datalist>`;

/** Every reservation of one student, in any week, or advice on narrowing the search. */
function searchResults(found, week) {
  const logins = uniqueLogins(found);
  if (!logins.length) return html`<span>No reservations found.</span>`;
  if (logins.length > 1) return html`<span>${logins.length} students match. Type the full login to see one.</span>`;
  return html`
    <span>${logins[0]}: ${found.length} ${found.length === 1 ? 'reservation' : 'reservations'}</span>
    ${found.map(({ day, start, end }) => html`
      <button type="button" class="result" data-action="show-booking" data-day="${day}" data-start="${start}"
        ${weekStart(day) === week && html`aria-current="true"`}>
        ${formatDay(day, { day: 'numeric', month: 'short', year: 'numeric' })}, ${formatRange({ start, end })}
      </button>`)}`;
}

const weekControls = (week, now) => html`
  <button type="button" class="today-button" data-action="show-this-week" ${week === weekStart(now.day) && 'disabled'}>Today</button>
  <button type="button" class="navbtn" data-action="shift-week" data-days="-7" aria-label="Previous week">${icon('left')}</button>
  <button type="button" class="navbtn" data-action="shift-week" data-days="7" aria-label="Next week">${icon('right')}</button>`;

function calendarGrid(week, bookings, mine, now) {
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(week, i));
  return html`
    <div class="calendar-grid" style="--slot-height:${SLOT_HEIGHT}px">
      <div class="day-head corner"></div>
      ${days.map(day => dayHeading(day, now))}
      <div class="hours">${Array.from({ length: 24 }, (_, hour) => html`
        <div class="hour">${formatClock(hour * 60)}</div>`)}
      </div>
      ${days.map(day => dayColumn(day, bookings.filter(booking => booking.day === day), mine, now))}
    </div>`;
}

const dayHeading = (day, now) => html`
  <div class="day-head" ${day === now.day && html`aria-current="date"`}>
    ${formatDay(day, { weekday: 'short' })} ${Number(day.slice(5, 7))}/${Number(day.slice(8))}
  </div>`;

function dayColumn(day, booked, mine, now) {
  const isOpen = isBookableDay(day, now);
  const free = isOpen && !IS_STAFF_PORTAL ? freeRanges(booked) : [];
  return html`
    <div class="daycol ${!isOpen && 'closed'}" data-day="${day}" aria-label="${day}">
      ${free.map(range => block(range, 'open', 'Available'))}
      ${booked.map(booking => bookingBlock(booking, mine, now))}
    </div>`;
}

function bookingBlock(booking, mine, now) {
  if (IS_STAFF_PORTAL) return block(booking, 'res', booking.login);
  if (!booking.own_id) return block(booking, 'res', 'Reserved');
  const reservation = mine.find(({ id }) => id === booking.own_id);
  const canCancel = reservation && isCancellable(reservation, now);
  return block(booking, 'own', 'My reservation', canCancel && cancelCross(reservation));
}

const cancelCross = ({ id, day, start, end }) => html`
  <button type="button" class="slot-x" data-action="confirm-cancel" data-id="${id}" title="Cancel reservation"
    aria-label="Cancel reservation ${day} ${formatClock(start)} to ${formatClock(end)}">${icon('close')}</button>`;

/** `type` is 'open', 'res' (someone else's) or 'own'. */
function block({ start, end }, type, label, action) {
  // Narrow columns: the hour labels already say am or pm, and the tooltip has both.
  const [from, to] = [start, end].map(minute => formatClock(minute).slice(0, -3));
  const text = end - start < TWO_LINE_MINUTES
    ? `${from} ${label}`
    : html`<span>${from} - ${to}</span>${label}`;
  return html`
    <div class="cellblock ${type} ${action && 'has-x'}" data-start="${start}" data-end="${end}"
      style="top:${toPixels(start)}px;height:${toPixels(end - start) - 1}px"
      title="${label} · ${formatRange({ start, end })}">
      ${type !== 'open' && text}${action}
    </div>`;
}
