// Small pieces of markup used by more than one page.

import { isCancellable } from '../shared/rules.js';
import { IS_DEMO } from './config.js';
import { reservationStatus } from './format.js';
import { html } from './html.js';
import { icon } from './icons.js';

/** The heading is for screen readers; each card shows its own title. */
export const pageIntro = title => html`
  ${IS_DEMO && html`<div class="demo-note">Test mode · No real reservations</div>`}
  <h1 class="sr-only">${title}</h1>`;

export const emptyState = (title, hint) => html`
  <div class="empty">${icon('calendar')}<strong>${title}</strong>${hint}</div>`;

export function statusBadge(reservation, now) {
  const { label, tone } = reservationStatus(reservation, now);
  return html`<span class="status ${tone}">${label}</span>`;
}

export const cancelButton = (reservation, now) => isCancellable(reservation, now) && html`
  <button type="button" class="danger" data-action="confirm-cancel" data-id="${reservation.id}">Cancel</button>`;
