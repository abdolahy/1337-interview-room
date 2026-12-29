import { isBookableDay, isCancellable, SLOT_MINUTES } from '../shared/rules.js';
import { middayUtc, shiftDay } from '../shared/time.js';
import { freeRanges } from './availability.js';
import { pageIntro } from './components.js';
import { byId, setContent } from './dom.js';
import { formatClock, formatDay, formatRange, formatWeek } from './format.js';
import { html } from './html.js';

// Pixels per slot. The styles receive it as --slot-height.
export const SLOT_HEIGHT = 15;
// Shorter blocks have room for one line of text only.
const TWO_LINE_MINUTES = 45;
const FIRST_VISIBLE_MINUTE = 8 * 60;

const toPixels = minutes => minutes / SLOT_MINUTES * SLOT_HEIGHT;

/** The Monday of the week that contains `day`. */
export const weekStart = day => shiftDay(day, -((middayUtc(day).getUTCDay() + 6) % 7));

export function renderCalendar(main, state) {
  const previous = byId('calendar-scroll');
  const top = previous?.scrollTop ?? toPixels(FIRST_VISIBLE_MINUTE);
  const left = previous?.scrollLeft ?? 0;
  setContent(main, calendarPage(state));
  byId('calendar-scroll').scrollTo(left, top);
}

function calendarPage({ me, now, week, bookings, reopened, mine }) {
  const onDay = (ranges, day) => ranges.filter(range => range.day === day);
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(week, i));
  return html`
    ${pageIntro('Room calendar')}
    ${!me.approved && html`
      <div class="banner">Your Intra login is awaiting Bocal approval. You can browse the schedule while you wait.</div>`}
    <section class="panel calendar-panel">
      <div class="calendar-head">
        <button type="button" class="secondary" data-action="reserve">Reserve the room</button>
        <h2>${formatWeek(week)}</h2>
        <div class="controls">
          <button type="button" class="today-button" data-action="show-this-week" ${week === weekStart(now.day) && 'disabled'}>Today</button>
          <button type="button" class="navbtn" data-action="shift-week" data-days="-7" aria-label="Previous week">${chevron('M9 1 3 7l6 6')}</button>
          <button type="button" class="navbtn" data-action="shift-week" data-days="7" aria-label="Next week">${chevron('m3 1 6 6-6 6')}</button>
        </div>
      </div>
      <div class="calendar-scroll" id="calendar-scroll">
        <div class="calendar-grid" style="--slot-height:${SLOT_HEIGHT}px">
          <div class="day-head corner"></div>
          ${days.map(day => dayHeading(day, now))}
          <div class="hours">${Array.from({ length: 24 }, (_, hour) => html`
            <div class="hour">${formatClock(hour * 60)}</div>`)}
          </div>
          ${days.map(day => {
            const booked = onDay(bookings, day);
            const free = isBookableDay(day, now) ? freeRanges(booked) : onDay(reopened, day);
            return dayColumn({ day, booked, free, mine, now });
          })}
        </div>
      </div>
      <div class="hint">Drag over free time to book it. Shaded days cannot be booked. Times are in Casablanca time.</div>
    </section>`;
}

const dayHeading = (day, now) => html`
  <div class="day-head" ${day === now.day && html`aria-current="date"`}>
    ${formatDay(day, { weekday: 'short' })} ${Number(day.slice(5, 7))}/${Number(day.slice(8))}
  </div>`;

const chevron = path => html`
  <svg viewBox="0 0 12 14" width="10" height="12" aria-hidden="true"><path d="${path}"/></svg>`;

function dayColumn({ day, booked, free, mine, now }) {
  return html`
    <div class="daycol ${!isBookableDay(day, now) && 'closed'}" data-day="${day}" aria-label="${day}">
      ${free.map(range => block(range, 'open', 'Available'))}
      ${booked.map(booking => bookingBlock(booking, mine, now))}
    </div>`;
}

function bookingBlock(booking, mine, now) {
  if (!booking.own_id) return block(booking, 'res', 'Reserved');
  const reservation = mine.find(({ id }) => id === booking.own_id);
  const canCancel = reservation && isCancellable(reservation, now);
  return block(booking, 'own', 'My reservation', canCancel && cancelCross(reservation));
}

const cancelCross = ({ id, day, start, end }) => html`
  <button type="button" class="slot-x" data-action="confirm-cancel" data-id="${id}" title="Cancel reservation"
    aria-label="Cancel reservation ${day} ${formatClock(start)} to ${formatClock(end)}">×</button>`;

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
