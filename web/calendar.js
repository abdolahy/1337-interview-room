import { isBookableDay, isCancellable, SLOT_MINUTES } from '../shared/rules.js';
import { formatMinute, middayUtc, shiftDay } from '../shared/time.js';
import { freeRanges } from './availability.js';
import { pageIntro } from './components.js';
import { byId, setContent } from './dom.js';
import { campusOffset, formatDay, formatRange, formatWeek } from './format.js';
import { html } from './html.js';

// Pixels per slot. The styles receive it as --slot-height.
export const SLOT_HEIGHT = 14;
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
        <div class="controls">
          <button type="button" class="navbtn" data-action="shift-week" data-days="-7" aria-label="Previous week">‹</button>
          <button type="button" class="navbtn" data-action="shift-week" data-days="7" aria-label="Next week">›</button>
          <button type="button" class="secondary" data-action="show-this-week">Today</button>
        </div>
        <div class="cal-title"><h2>${formatWeek(week)}</h2><small>Weekly schedule · Casablanca time</small></div>
        <button type="button" class="primary" data-action="reserve">Reserve the room</button>
      </div>
      <div class="legend">
        <span><i class="swatch open"></i>Available</span>
        <span><i class="swatch res"></i>Reserved</span>
        <span><i class="swatch own"></i>My reservation</span>
        <span><i class="swatch closed"></i>Unavailable</span>
      </div>
      <div class="calendar-scroll" id="calendar-scroll">
        <div class="calendar-grid" style="--slot-height:${SLOT_HEIGHT}px">
          <div class="day-head zone">${campusOffset()}</div>
          ${days.map(day => dayHeading(day, now))}
          <div class="hours">${Array.from({ length: 24 }, (_, hour) => html`
            <div class="hour">${formatMinute(hour * 60)}</div>`)}
          </div>
          ${days.map(day => {
            const booked = onDay(bookings, day);
            const free = isBookableDay(day, now) ? freeRanges(booked) : onDay(reopened, day);
            return dayColumn({ day, booked, free, mine, now });
          })}
        </div>
      </div>
      <div class="hint">Click and drag across green availability to select an interview range. Red means reserved by another student. Time missed by a no-show reopens the same day. Use × to cancel your own future reservation.</div>
    </section>`;
}

const dayHeading = (day, now) => html`
  <div class="day-head ${day === now.day && 'today'}">
    ${formatDay(day, { weekday: 'short' })} ${formatDay(day, { day: '2-digit', month: '2-digit' })}
  </div>`;

function dayColumn({ day, booked, free, mine, now }) {
  const tone = day < now.day ? 'past' : free.length > 0 && 'selectable';
  return html`
    <div class="daycol ${tone} ${day === now.day && 'today'}" data-day="${day}" aria-label="${day}">
      ${free.map(range => block(range, 'open', 'Available'))}
      ${booked.map(booking => bookingBlock(booking, mine, now))}
      ${day === now.day && html`<div class="nowline" style="top:${toPixels(now.minute)}px"></div>`}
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
    aria-label="Cancel reservation ${day} ${formatMinute(start)} to ${formatMinute(end)}">×</button>`;

/** `type` is 'open', 'res' (someone else's) or 'own'. */
function block({ start, end }, type, label, action) {
  const text = end - start < TWO_LINE_MINUTES
    ? `${formatMinute(start)} ${label}`
    : html`<span>${formatRange({ start, end })}</span>${label}`;
  return html`
    <div class="cellblock ${type} ${action && 'has-x'}" data-start="${start}" data-end="${end}"
      style="top:${toPixels(start)}px;height:${toPixels(end - start) - 1}px"
      title="${label} · ${formatMinute(start)} – ${formatMinute(end)}">
      ${text}${action}
    </div>`;
}
