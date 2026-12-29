// The page frame: side navigation and account menu.

import { IS_STAFF_PORTAL } from './config.js';
import { byId, setContent } from './dom.js';
import { html } from './html.js';
import { canInstall } from './install.js';

const PAGES = IS_STAFF_PORTAL
  ? [{ view: 'records', icon: '≡', label: 'Reservation records' }]
  : [
    { view: 'calendar', icon: '▦', label: 'Room calendar' },
    { view: 'mine', icon: '◷', label: 'My bookings' }
  ];

const icon = symbol => html`<span class="nav-icon" aria-hidden="true">${symbol}</span>`;

function pageButton(page, currentView) {
  const current = page.view === currentView && html`class="on" aria-current="page"`;
  return html`
    <button type="button" ${current} data-action="navigate" data-view="${page.view}">${icon(page.icon)}${page.label}</button>`;
}

export function renderNav(currentView) {
  setContent(byId('nav'), html`
    ${PAGES.map(page => pageButton(page, currentView))}
    ${canInstall() && html`
      <button type="button" data-action="install-app">${icon('↓')}Install app</button>`}
    ${!IS_STAFF_PORTAL && html`
      <button type="button" data-action="show-useful-links">${icon('↗')}Other useful links</button>`}`);
}

export function renderProfile({ login, role }) {
  setContent(byId('profile'), html`
    <details class="profile-menu" id="profile-menu">
      <summary aria-label="Account menu for ${login}">
        <div class="avatar">${login.slice(0, 1).toUpperCase()}</div>
        <div><strong>${login}</strong><small>${role === 'staff' ? 'Bocal staff' : 'Student'}</small></div>
        <span class="profile-chevron" aria-hidden="true">⌄</span>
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
