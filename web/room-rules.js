import { openDialog } from './dialog.js';
import { html } from './html.js';

const RULES = [
  'Book at least a day before. First come, first served.',
  'Get the key from Bocal 30 minutes before your interview.',
  'Bring the key back as soon as you finish.',
  'If you cannot come, cancel before it starts so someone else can use the room.',
  'Bocal can see who booked and when.'
];

export const rulesList = () => html`
  <ol class="rules-list">${RULES.map(rule => html`<li>${rule}</li>`)}</ol>`;

export function showRules() {
  openDialog('Room rules', html`
    ${rulesList()}
    <div class="dialog-actions">
      <button type="button" class="primary" data-action="close-dialog">Close</button>
    </div>`);
}
