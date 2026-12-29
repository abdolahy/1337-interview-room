import { openDialog } from './dialog.js';
import { formatDay, formatRange } from './format.js';
import { html } from './html.js';

export function openCancelDialog({ id, day, start, end }) {
  openDialog('Cancel this booking?', html`
    <p><strong>${formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}, ${formatRange({ start, end })}</strong></p>
    <p>Someone else can then book this time. Staff will still see that you cancelled.</p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Keep it</button>
      <button type="button" class="danger" data-action="cancel" data-id="${id}">Cancel booking</button>
    </div>`);
}
