import { openDialog } from './dialog.js';
import { html } from './html.js';

export function openCancelDialog(id) {
  openDialog('Cancel this booking?', html`
    <p>Someone else can then book this time. Staff will still see that you cancelled.</p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Keep it</button>
      <button type="button" class="danger" data-action="cancel" data-id="${id}">Cancel booking</button>
    </div>`);
}
