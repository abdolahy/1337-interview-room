import { byId } from './dom.js';
import { html } from './html.js';
import { icon } from './icons.js';

const TOAST_MS = 6000;
let toastTimer;

export function openDialog(title, body) {
  byId('dialog-body').innerHTML = html`
    <div class="dialog-title">
      <h2 id="dialog-heading">${title}</h2>
      <button type="button" data-action="close-dialog" aria-label="Close">${icon('close')}</button>
    </div>
    ${body}`;
  byId('dialog').showModal();
}

export const closeDialog = () => byId('dialog').close();

export const isDialogOpen = () => byId('dialog').open;

export function showToast(message, { isError = false } = {}) {
  const toast = byId('toast');
  toast.textContent = message;
  toast.className = isError ? 'toast bad' : 'toast';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), TOAST_MS);
}
