import { openDialog } from './dialog.js';
import { html } from './html.js';

export function openCancelDialog({ id, isLate }) {
  openDialog('Cancel reservation?', html`
    <p>${isLate
      ? 'Your interview is today, so this will be recorded as a late cancellation.'
      : 'This releases the time for another student. Your cancellation remains in staff records.'}</p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Keep reservation</button>
      <button type="button" class="danger" data-action="cancel" data-id="${id}">Cancel reservation</button>
    </div>`);
}
