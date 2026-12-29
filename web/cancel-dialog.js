import { openDialog } from './dialog.js';
import { html } from './html.js';

export function openCancelDialog(id) {
  openDialog('Cancel reservation?', html`
    <p>This releases the time for another student. Your cancellation remains in staff records.</p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Keep reservation</button>
      <button type="button" class="danger" data-action="cancel" data-id="${id}">Cancel reservation</button>
    </div>`);
}
