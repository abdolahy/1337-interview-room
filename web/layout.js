// The page frame: the menu on the left and the account menu.

import { IS_STAFF_PORTAL } from './config.js';
import { byId, setContent } from './dom.js';
import { html } from './html.js';
import { icon } from './icons.js';
import { canInstall } from './install.js';

const PAGES = [
  { view: 'calendar', icon: 'calendar', label: 'Calendar' },
  IS_STAFF_PORTAL
    ? { view: 'records', icon: 'records', label: 'Records' }
    : { view: 'mine', icon: 'clock', label: 'My bookings' }
];

const navButton = (iconName, label, attributes) => html`
  <button type="button" ${attributes}>${icon(iconName)}${label}</button>`;

const pageButton = ({ view, icon: iconName, label }, currentView) => navButton(iconName, label, html`
  data-action="navigate" data-view="${view}" ${view === currentView && html`class="on" aria-current="page"`}`);

export function renderNav(currentView) {
  setContent(byId('nav'), html`
    ${PAGES.map(page => pageButton(page, currentView))}
    ${navButton('info', 'Room rules', html`data-action="show-rules"`)}
    ${!IS_STAFF_PORTAL && navButton('external', 'Useful links', html`data-action="show-useful-links"`)}
    ${canInstall() && navButton('download', 'Install app', html`data-action="install-app"`)}`);
}

export function renderProfile({ login, role }) {
  setContent(byId('profile'), html`
    <details class="profile-menu" id="profile-menu">
      <summary aria-label="Account menu for ${login}">
        <span class="avatar" aria-hidden="true">${login.slice(0, 1).toUpperCase()}</span>
        <strong>${login}</strong>
        ${icon('down')}
      </summary>
      <div class="profile-dropdown">
        <p>Signed in as ${role === 'staff' ? 'staff' : 'a student'}</p>
        <button type="button" data-action="sign-out">${icon('signOut')}Sign out</button>
      </div>
    </details>`);
}

export const isProfileMenuOpen = () => Boolean(byId('profile-menu')?.open);

/** Closes the account menu on an outside click or Escape. */
export function enableProfileMenuDismissal() {
  document.addEventListener('click', event => {
    const menu = byId('profile-menu');
    if (menu?.open && !menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !isProfileMenuOpen()) return;
    const menu = byId('profile-menu');
    menu.open = false;
    menu.querySelector('summary').focus();
  });
}
