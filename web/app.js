// Entry point: holds the state, loads data and maps data-action buttons to code.

import { shiftDay } from '../shared/time.js';
import { get, isSessionExpired, post } from './api.js';
import { openBookingDialog, toggleInlineRules } from './booking-dialog.js';
import { openCancelDialog } from './cancel-dialog.js';
import { enableCalendarDrag, isDragging } from './calendar-drag.js';
import { renderCalendar, scrollToBooking, updateCalendar, weekStart } from './calendar.js';
import { IS_STAFF_PORTAL } from './config.js';
import { showDiscord } from './discord-dialog.js';
import { closeDialog, isDialogOpen, showToast } from './dialog.js';
import { byId } from './dom.js';
import { html } from './html.js';
import { enableInstall, installApp } from './install.js';
import { enableProfileMenuDismissal, isProfileMenuOpen, renderNav, renderProfile } from './layout.js';
import { renderMyBookings } from './my-bookings.js';
import { findStudentBookings, intraLogin, nearestBooking } from './records-data.js';
import { exportCsv, NO_FILTERS, renderRecords, updateRecords } from './records.js';
import { askForNotifications, startReminders } from './reminders.js';
import { showRules } from './room-rules.js';
import { demoSignIn, showSignIn, signOut } from './sign-in.js';
import { syncThemeButtons, toggleTheme } from './theme.js';
import { showUsefulLinks } from './useful-links.js';

const REFRESH_MS = 60_000;

const PAGES = { calendar: renderCalendar, mine: renderMyBookings, records: renderRecords };
// Pages with inputs or a scroll position to keep when only the data changes.
const UPDATES = { calendar: updateCalendar, records: updateRecords };

const state = {
  me: null,
  now: null, // { day, minute } in campus time, as of the last load
  view: 'calendar',
  week: null, // Monday of the week shown
  bookings: [], // students: everyone's booked times in that week, without logins
  mine: [],
  records: [], // staff: every booking, newest first
  filters: { ...NO_FILTERS }
};

let shownView = null; // null while signed out or showing an error
let requestedWeek = null; // ahead of state.week while a week is loading
let latestLoad = null;

const actions = {
  'toggle-theme': toggleTheme,
  'show-rules': showRules,
  'show-useful-links': showUsefulLinks,
  'show-discord': showDiscord,
  'install-app': installApp,
  'toggle-inline-rules': toggleInlineRules,
  'close-dialog': closeDialog,
  'demo-sign-in': ({ dataset }) => demoSignIn(dataset.role),
  'sign-out': signOut,
  'reload': () => location.reload(),
  'navigate': ({ dataset }) => navigate(dataset.view),
  'show-this-week': () => changeWeek(weekStart(state.now.day)),
  'shift-week': ({ dataset }) => changeWeek(shiftDay(requestedWeek, Number(dataset.days))),
  'show-booking': ({ dataset }) => showBooking(dataset),
  'reserve': () => reserve(),
  'confirm-cancel': ({ dataset }) => openCancelDialog(state.mine.find(({ id }) => id === dataset.id)),
  'cancel': ({ dataset }) => cancelReservation(dataset.id),
  'export-csv': () => exportCsv(state)
};

async function loadPage(week) {
  const { me, today, minute } = await get('session');
  const page = { me, now: { day: today, minute }, week: week ?? weekStart(today) };
  if (!canUsePortal(me)) return page;
  if (IS_STAFF_PORTAL) return { ...page, records: (await get('staff')).rows };

  const [calendar, mine] = await Promise.all([get(`calendar?from=${page.week}`), get('mine')]);
  return { ...page, bookings: calendar.rows, mine: mine.rows };
}

const canUsePortal = me => Boolean(me) && (!IS_STAFF_PORTAL || me.role === 'staff');

/** Loads and shows fresh data. State changes only on success, and only for the newest load. */
async function refresh({ week = requestedWeek, inBackground = false } = {}) {
  const load = latestLoad = Symbol('load');
  requestedWeek = week;
  try {
    const page = await loadPage(week);
    if (load !== latestLoad || (inBackground && isUserBusy())) return;
    Object.assign(state, page);
    requestedWeek = state.week;
    showLoadedPage();
  } catch (error) {
    if (load !== latestLoad) return;
    requestedWeek = state.week;
    throw error;
  } finally {
    if (load === latestLoad) latestLoad = null;
  }
}

function showLoadedPage() {
  if (!canUsePortal(state.me)) {
    endSession();
    return;
  }
  document.body.classList.remove('signed-out');
  renderProfile(state.me);
  if (shownView === state.view && UPDATES[shownView]) UPDATES[shownView](state);
  else showPage();
}

function showPage() {
  renderNav(state.view);
  PAGES[state.view](byId('main'), state);
  shownView = state.view;
}

function navigate(view) {
  state.view = view;
  state.filters = { ...NO_FILTERS };
  showPage();
}

function endSession() {
  shownView = null;
  closeDialog();
  showSignIn();
}

function handleError(error) {
  if (isSessionExpired(error)) endSession();
  else showToast(error.message, { isError: true });
}

async function changeWeek(week) {
  try {
    await refresh({ week });
  } catch (error) {
    handleError(error);
  }
}

async function showBooking({ day, start }) {
  const week = weekStart(day);
  if (week !== requestedWeek) await changeWeek(week);
  if (state.week === week) scrollToBooking({ day, start });
}

/** Once the search finds a single student, the calendar moves to their nearest booking. */
function searchStudent() {
  updateCalendar(state);
  if (!state.filters.student.trim()) return;
  const found = findStudentBookings(state.records, state.filters.student);
  if (new Set(found.map(intraLogin)).size === 1) showBooking(nearestBooking(found, state.now));
}

function reserve(range) {
  if (state.me.role !== 'student' || !state.me.approved) {
    showToast('Bocal has to approve your account before you can book.', { isError: true });
    return;
  }
  // Bookings are loaded for one week only. Outside it, the server still refuses a taken time.
  openBookingDialog({ today: state.now.day, bookings: state.bookings, range, onSubmit: book });
}

async function book(booking) {
  try {
    await post('book', booking);
  } catch (error) {
    if (!isSessionExpired(error)) throw error;
    endSession();
    return;
  }
  closeDialog();
  askForNotifications();
  await showSaved('Booked. Keep this page open if you want a reminder 30 minutes before.', weekStart(booking.day));
}

async function cancelReservation(id) {
  closeDialog();
  try {
    await post('cancel', { id });
  } catch (error) {
    handleError(error);
    return;
  }
  await showSaved('Your booking is cancelled.');
}

/** The change is already saved here, so a failed reload must not look like a failed change. */
async function showSaved(message, week) {
  try {
    await refresh({ week });
    showToast(message);
  } catch (error) {
    if (isSessionExpired(error)) endSession();
    else showToast(`${message} Reload the page to see it.`);
  }
}

const isUserBusy = () => isDialogOpen() || isProfileMenuOpen() || isDragging();

async function autoRefresh() {
  const isLivePage = shownView === 'calendar' || shownView === 'records';
  if (!isLivePage || latestLoad || isUserBusy()) return;
  try {
    await refresh({ inBackground: true });
  } catch (error) {
    // Other failures are usually a brief loss of connection; the next refresh retries.
    if (isSessionExpired(error) && !isUserBusy()) endSession();
  }
}

function showLoadError(error) {
  byId('main').innerHTML = html`
    <div class="entry-card">
      <h1>The page did not load</h1>
      <p>${error.message}</p>
      <button type="button" class="primary" data-action="reload">Try again</button>
    </div>`;
}

async function boot() {
  syncThemeButtons();
  enableProfileMenuDismissal();
  enableInstall(() => shownView && renderNav(state.view));
  enableCalendarDrag(reserve);
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (button) actions[button.dataset.action](button);
  });
  document.addEventListener('input', event => {
    const { filter } = event.target.dataset;
    if (!filter) return;
    state.filters[filter] = event.target.value;
    if (filter === 'student') searchStudent();
    else updateRecords(state);
  });

  try {
    await refresh();
  } catch (error) {
    if (isSessionExpired(error)) endSession();
    else showLoadError(error);
  }
  setInterval(autoRefresh, REFRESH_MS);
  if (!IS_STAFF_PORTAL) startReminders(() => state.mine);
}

boot();
