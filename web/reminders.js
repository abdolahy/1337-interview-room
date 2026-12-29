// Reminds students of bookings made on the site, while it is open in a tab or as an app.

import { hasStarted, isReminderDue } from '../shared/rules.js';
import { campusNow } from '../shared/time.js';
import { get } from './api.js';
import { showToast } from './dialog.js';
import { formatRange } from './format.js';

const CHECK_MS = 30_000;
const STORAGE_KEY = 'room-reminded';

/** The browser asks the student once. Without permission, the reminder shows only in the page. */
export function askForNotifications() {
  if (globalThis.Notification?.permission === 'default') Notification.requestPermission().catch(() => {});
}

/** `getBookings` returns the student's own bookings as last loaded. */
export function startReminders(getBookings) {
  const check = () => remind(getBookings).catch(() => {}); // the next check retries
  check();
  setInterval(check, CHECK_MS);
}

async function remind(getBookings) {
  const isDue = booking => !booking.cancelled_at && isReminderDue(booking, campusNow());
  const isNew = booking => !readReminded().includes(booking.id);
  if (!getBookings().some(booking => isDue(booking) && isNew(booking))) return;

  // It may have been cancelled in another tab since then.
  const { rows } = await get('mine');
  for (const booking of rows.filter(row => isDue(row) && isNew(row))) {
    const upcoming = rows.filter(row => !hasStarted(row, campusNow())).map(row => row.id);
    const kept = readReminded().filter(id => upcoming.includes(id));
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...kept, booking.id]));
    await notify(booking);
  }
}

function readReminded() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
  } catch {
    return [];
  }
}

async function notify(booking) {
  const title = `Interview room: ${formatRange(booking)}`;
  const body = 'You can collect the key at Bocal now.';
  showToast(`${title}. ${body}`);
  if (globalThis.Notification?.permission !== 'granted') return;
  // Phones only allow notifications from the service worker.
  const worker = await navigator.serviceWorker?.getRegistration();
  const options = { body, tag: booking.id, icon: '/assets/icons/icon-192.png' };
  if (worker) await worker.showNotification(title, options);
  else new Notification(title, options);
}
