// The page frame: side navigation and account menu.

import { IS_STAFF_PORTAL } from './config.js';
import { byId, setContent } from './dom.js';
import { html } from './html.js';
import { canInstall } from './install.js';

// Line icons, drawn on a 24-unit square.
const ICONS = {
  calendar: 'M3 5h18v16H3zM3 10h18M8 2v5M16 2v5M8 14h2M14 14h2M8 17.5h2M14 17.5h2',
  bookings: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2.5',
  records: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
  install: 'M12 3v12M7.5 10.5 12 15l4.5-4.5M4 17v4h16v-4',
  links: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z'
};

const PAGES = IS_STAFF_PORTAL
  ? [{ view: 'records', icon: 'records', label: 'Records' }]
  : [
    { view: 'calendar', icon: 'calendar', label: 'Calendar' },
    { view: 'mine', icon: 'bookings', label: 'My bookings' }
  ];

/** Wide screens show the icon alone, so the label is also the tooltip. */
const navButton = (icon, label, attributes) => html`
  <button type="button" title="${label}" ${attributes}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon]}"/></svg>
    <span>${label}</span>
  </button>`;

const pageButton = ({ view, icon, label }, currentView) => navButton(icon, label, html`
  data-action="navigate" data-view="${view}" ${view === currentView && html`class="on" aria-current="page"`}`);

export function renderNav(currentView) {
  setContent(byId('nav'), html`
    ${PAGES.map(page => pageButton(page, currentView))}
    ${!IS_STAFF_PORTAL && navButton('links', 'Useful links', html`data-action="show-useful-links"`)}
    ${canInstall() && navButton('install', 'Install app', html`data-action="install-app"`)}`);
}

export function renderProfile({ login, role }) {
  setContent(byId('profile'), html`
    <details class="profile-menu" id="profile-menu">
      <summary aria-label="Account menu for ${login}">
        <span><strong>${login}</strong><small>${role === 'staff' ? 'Bocal staff' : 'Student'}</small></span>
        <span class="avatar">${login.slice(0, 1).toUpperCase()}</span>
      </summary>
      <div class="profile-dropdown">
        <button type="button" data-action="sign-out"><span class="logout-icon" aria-hidden="true">⎋</span> Sign out</button>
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
