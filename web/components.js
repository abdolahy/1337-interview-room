// Small pieces of markup used by more than one page.

import { isCancellable } from '../shared/rules.js';
import { IS_DEMO, ROOM_LOCATION } from './config.js';
import { html } from './html.js';

export const pageIntro = title => html`
  <div class="page-intro">
    <h1>${title}</h1>
    <p>${IS_DEMO ? 'Test version, bookings here are not real.' : ROOM_LOCATION}</p>
  </div>`;

export const emptyState = (title, hint, action) => html`
  <div class="empty"><strong>${title}</strong>${hint}${action}</div>`;

export const bookButton = html`
  <button type="button" class="primary" data-action="reserve">Book the room</button>`;

export const cancelButton = (reservation, now) => isCancellable(reservation, now) && html`
  <button type="button" class="danger" data-action="confirm-cancel" data-id="${reservation.id}">Cancel</button>`;
