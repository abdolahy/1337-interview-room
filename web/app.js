// Entry point: holds the state, loads data and maps data-action buttons to code.

import { isLateCancellation } from '../shared/rules.js';
import { shiftDay } from '../shared/time.js';
import { get, isSessionExpired, post } from './api.js';
import { openBookingDialog, toggleInlineRules } from './booking-dialog.js';
import { openCancelDialog } from './cancel-dialog.js';
import { enableCalendarDrag, isDragging } from './calendar-drag.js';
import { renderCalendar, weekStart } from './calendar.js';
import { IS_STAFF_PORTAL } from './config.js';
import { closeDialog, isDialogOpen, showToast } from './dialog.js';
import { byId } from './dom.js';
import { html } from './html.js';
import { enableInstall, installApp } from './install.js';
import { enableProfileMenuDismissal, isProfileMenuOpen, renderNav, renderProfile } from './layout.js';
import { renderMyBookings } from './my-bookings.js';
import {
  exportCsv, NO_FILTERS, openCorrectionDialog, renderRecords, showActivity, updateRecords
} from './records.js';
import { showRules } from './room-rules.js';
import { demoSignIn, showSignIn, signOut } from './sign-in.js';
import { syncThemeButtons, toggleTheme } from './theme.js';
import { showUsefulLinks } from './useful-links.js';

const REFRESH_MS = 60_000;

const PAGES = { calendar: renderCalendar, mine: renderMyBookings, records: renderRecords };

const state = {
  me: null,
  now: null, // { day, minute } in campus time, as of the last load
  view: IS_STAFF_PORTAL ? 'records' : 'calendar',
  week: null, // Monday of the week shown
  bookings: [], // everyone's bookings in that week, without identities
  reopened: [], // time today that a no-show gave up, if this week is shown
  mine: [],
  records: [],
  filters: { ...NO_FILTERS }
};

let shownView = null; // null while signed out or showing an error
let requestedWeek = null; // ahead of state.week while a week is loading
let latestLoad = null;

const actions = {
  'toggle-theme': toggleTheme,
  'show-rules': showRules,
  'show-useful-links': showUsefulLinks,
  'install-app': installApp,
  'toggle-inline-rules': toggleInlineRules,
  'close-dialog': closeDialog,
  'demo-sign-in': ({ dataset }) => demoSignIn(dataset.role),
  'sign-out': signOut,
  'reload': () => location.reload(),
  'navigate': ({ dataset }) => navigate(dataset.view),
  'show-this-week': () => changeWeek(weekStart(state.now.day)),
  'shift-week': ({ dataset }) => changeWeek(shiftDay(requestedWeek, Number(dataset.days))),
  'reserve': () => reserve(),
  'confirm-cancel': ({ dataset }) => confirmCancel(dataset.id),
  'cancel': ({ dataset }) => {
    closeDialog();
    return updateReservation('cancel', { id: dataset.id }, 'Reservation cancelled.');
  },
  'collect': ({ dataset }) => updateReservation('collect', { id: dataset.id }, 'Key collection recorded.'),
  'show-activity': ({ dataset }) => showActivity(findRecord(dataset.id)),
  'open-correction': ({ dataset }) => openCorrectionDialog(findRecord(dataset.id)),
  'correct-attendance': ({ dataset }) => correctAttendance(dataset.id, dataset.attendance || null),
  'export-csv': () => exportCsv(state)
};

async function loadPage(week) {
  const { me, today, minute } = await get('session');
  const page = { me, now: { day: today, minute }, week: week ?? weekStart(today) };
  if (!canUsePortal(me)) return page;
  if (IS_STAFF_PORTAL) return { ...page, records: (await get('staff')).rows };

  const [calendar, mine] = await Promise.all([get(`calendar?from=${page.week}`), get('mine')]);
  return { ...page, bookings: calendar.rows, reopened: calendar.open, mine: mine.rows };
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
  if (shownView === 'records') updateRecords(state);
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

function reserve(range) {
  if (state.me.role !== 'student' || !state.me.approved) {
    showToast('Bocal approval is required before booking.', { isError: true });
    return;
  }
  openBookingDialog({
    today: state.now.day,
    allowToday: state.reopened.length > 0,
    range,
    onSubmit: book
  });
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
  await showSaved('Reservation confirmed.', weekStart(booking.day));
}

const findRecord = id => state.records.find(record => record.id === id);

function confirmCancel(id) {
  const booking = state.mine.find(row => row.id === id); // always missing for staff
  const isLate = Boolean(booking) && isLateCancellation({
    ...booking,
    cancelled_at: new Date().toISOString(),
    cancelled_by: booking.uid
  });
  openCancelDialog({ id, isLate });
}

/** `attendance` is 'attended', 'excused', or null to restore the no-show. */
function correctAttendance(id, attendance) {
  closeDialog();
  const message = attendance ? 'Attendance corrected.' : 'No-show restored.';
  return updateReservation('attendance', { id, attendance }, message);
}

async function updateReservation(path, body, message) {
  try {
    await post(path, body);
  } catch (error) {
    handleError(error);
    return;
  }
  await showSaved(message);
}

/** The change is already saved here, so a failed reload must not look like a failed change. */
async function showSaved(message, week) {
  try {
    await refresh({ week });
    showToast(message);
  } catch (error) {
    if (isSessionExpired(error)) endSession();
    else showToast(`${message} Reload the page to see the change.`);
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
    <div class="auth-card panel">
      <h1>Unable to load</h1>
      <p>${error.message}</p>
      <button type="button" class="primary" data-action="reload">Retry</button>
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
    updateRecords(state);
  });

  try {
    await refresh();
  } catch (error) {
    if (isSessionExpired(error)) endSession();
    else showLoadError(error);
  }
  setInterval(autoRefresh, REFRESH_MS);
}

boot();
