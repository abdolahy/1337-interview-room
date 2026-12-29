import { post } from './api.js';
import { IS_DEMO, IS_STAFF_PORTAL, ROOM_LOCATION } from './config.js';
import { showToast } from './dialog.js';
import { byId } from './dom.js';
import { html } from './html.js';
import { icon } from './icons.js';
import { syncThemeButtons } from './theme.js';

const PENDING_ROLE_KEY = 'room-test-role';

const AUTH_ERRORS = {
  not_configured: '42 Intra sign-in is not configured yet.',
  invalid_state: 'Your sign-in session expired. Please try again.',
  token_failed: '42 could not complete authentication. Please try again.',
  identity_failed: 'We could not verify your Intra account.',
  campus_required: 'This service is reserved for verified 1337 accounts.',
  staff_required: 'This account is not verified as 1337 staff.',
  login_failed: 'Sign-in could not be completed. Please try again.'
};

const studentLabel = html`${icon('person')}Sign in as student`;
const staffLabel = html`${icon('key')}Sign in as staff`;

const demoButtons = html`
  <button type="button" class="primary" data-action="demo-sign-in" data-role="student">${studentLabel}</button>
  <button type="button" class="secondary" data-action="demo-sign-in" data-role="staff">${staffLabel}</button>`;

const intraLinks = html`
  <a class="primary" href="/auth/42/start" target="_top">${studentLabel}</a>
  <a class="secondary" href="/auth/42/start?role=staff" target="_top">${staffLabel}</a>`;

export function showSignIn() {
  const error = AUTH_ERRORS[new URLSearchParams(location.search).get('auth_error')];
  document.body.classList.add('signed-out');
  byId('main').innerHTML = html`
    <button type="button" class="theme-toggle login-theme" data-action="toggle-theme"></button>
    <div class="login-card panel">
      <div class="logo"><b>1337</b></div>
      <h1>Interview room</h1>
      <span class="pill">${ROOM_LOCATION}</span>
      ${error && html`<p class="login-error" role="alert">${error}</p>`}
      ${IS_DEMO ? demoButtons : intraLinks}
      ${IS_DEMO && html`<p class="login-note">Private demo · Test accounts only</p>`}
    </div>`;
  syncThemeButtons();
  if (IS_DEMO) resumeDemoSignIn();
}

/** Each portal has its own session, so the other role continues on the other page. */
export async function demoSignIn(role) {
  if ((role === 'staff') !== IS_STAFF_PORTAL) {
    sessionStorage.setItem(PENDING_ROLE_KEY, role);
    location.assign(role === 'staff' ? '/staff' : '/');
    return;
  }
  try {
    await post('demo-login', { role });
    location.reload();
  } catch (error) {
    showToast(error.message, { isError: true });
  }
}

function resumeDemoSignIn() {
  const role = sessionStorage.getItem(PENDING_ROLE_KEY);
  sessionStorage.removeItem(PENDING_ROLE_KEY);
  if (role && (role === 'staff') === IS_STAFF_PORTAL) demoSignIn(role);
}

export async function signOut() {
  try {
    await fetch(IS_DEMO ? '/api/demo-logout' : '/auth/42/logout', { method: 'POST' });
  } finally {
    if (IS_DEMO) location.reload();
    else location.assign('/');
  }
}
