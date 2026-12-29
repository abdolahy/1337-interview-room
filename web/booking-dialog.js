import { DAY_MINUTES, MAX_DAYS_AHEAD, SLOT_MINUTES } from '../shared/rules.js';
import { shiftDay } from '../shared/time.js';
import { firstFreeTime } from './availability.js';
import { openDialog } from './dialog.js';
import { byId } from './dom.js';
import { formatClock } from './format.js';
import { html } from './html.js';
import { icon } from './icons.js';
import { rulesList } from './room-rules.js';

const DEFAULT_START = 9 * 60;
const DEFAULT_DURATION = 45;

/**
 * Opens the booking form. Without a `range` it offers the first free time tomorrow
 * between the known `bookings`. `onSubmit` receives the booking and may throw; the
 * error is then shown in the form.
 */
export function openBookingDialog({ today, bookings, range, onSubmit }) {
  const tomorrow = shiftDay(today, 1);
  const { day, start, end } = range ?? {
    day: tomorrow,
    ...firstFreeTime(bookings.filter(booking => booking.day === tomorrow), DEFAULT_START, DEFAULT_DURATION)
  };
  openDialog('Book the room', bookingForm({ firstDay: tomorrow, lastDay: shiftDay(today, MAX_DAYS_AHEAD), day, start, end }));

  const form = byId('booking-form');
  keepDuration(form.elements.start, form.elements.end);
  form.addEventListener('input', () => { byId('booking-error').textContent = ''; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    submitBooking(form, onSubmit);
  });
}

const bookingForm = ({ firstDay, lastDay, day, start, end }) => html`
  <form id="booking-form">
    <div class="field">
      <label for="day">Date</label>
      <input id="day" type="date" required min="${firstDay}" max="${lastDay}" value="${day}">
    </div>
    <div class="formrow">
      <div class="field">
        <label for="start">From</label>
        <select id="start">${timeOptions(0, DAY_MINUTES - SLOT_MINUTES, start)}</select>
      </div>
      <div class="field">
        <label for="end">Until</label>
        <select id="end">${timeOptions(SLOT_MINUTES, DAY_MINUTES, end)}</select>
      </div>
    </div>
    <p id="duration" role="status"></p>
    <div class="check">
      <input type="checkbox" id="agree" required>
      <label for="agree">I have read the room rules</label>
      <button type="button" class="rules-trigger" data-action="toggle-inline-rules" title="Show room rules"
        aria-label="Show room rules" aria-expanded="false" aria-controls="inline-rules">${icon('info')}</button>
    </div>
    <div class="rules-inline hidden" id="inline-rules">${rulesList()}</div>
    <div class="error" id="booking-error" role="alert"></div>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Cancel</button>
      <button type="submit" class="primary">Book</button>
    </div>
  </form>`;

function timeOptions(first, last, selected) {
  const count = (last - first) / SLOT_MINUTES + 1;
  return Array.from({ length: count }, (_, i) => first + i * SLOT_MINUTES).map(minute => html`
    <option value="${minute}" ${minute === selected && 'selected'}>${formatClock(minute)}</option>`);
}

/** Moving the start moves the end with it, so the chosen duration stays the same. */
function keepDuration(startSelect, endSelect) {
  const selectedDuration = () => Number(endSelect.value) - Number(startSelect.value);
  let chosen = selectedDuration();

  const describe = () => {
    const minutes = selectedDuration();
    byId('duration').textContent = minutes > 0
      ? `${minutes} minutes`
      : 'The end has to be after the start.';
  };
  startSelect.addEventListener('change', () => {
    endSelect.value = Math.min(Number(startSelect.value) + chosen, DAY_MINUTES);
    describe();
  });
  endSelect.addEventListener('change', () => {
    if (selectedDuration() > 0) chosen = selectedDuration();
    describe();
  });
  describe();
}

async function submitBooking(form, onSubmit) {
  const { day, start, end, agree } = form.elements;
  const submitButton = form.querySelector('[type=submit]');
  submitButton.disabled = true;
  try {
    await onSubmit({
      day: day.value,
      start: Number(start.value),
      end: Number(end.value),
      agree: agree.checked
    });
  } catch (error) {
    byId('booking-error').textContent = error.message;
    submitButton.disabled = false;
  }
}

export function toggleInlineRules(button) {
  const isHidden = byId('inline-rules').classList.toggle('hidden');
  button.setAttribute('aria-expanded', String(!isHidden));
}
