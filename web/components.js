// Small pieces of markup used by more than one page.

import { isCancellable } from '../shared/rules.js';
import { IS_DEMO, ROOM_LOCATION } from './config.js';
import { html } from './html.js';
import { icon } from './icons.js';

export const pageIntro = title => html`
  <div class="page-intro">
    <h1>${title}</h1>
    <span class="pill">${IS_DEMO ? 'Test mode · No real reservations' : ROOM_LOCATION}</span>
  </div>`;

export const emptyState = (title, hint) => html`
  <div class="empty">${icon('calendar')}<strong>${title}</strong>${hint}</div>`;

export const statusBadge = (label, tone) => html`<span class="status ${tone}">${label}</span>`;

export const cancelButton = (reservation, now) => isCancellable(reservation, now) && html`
  <button type="button" class="danger" data-action="confirm-cancel" data-id="${reservation.id}">Cancel</button>`;
