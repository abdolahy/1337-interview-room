import { openDialog } from './dialog.js';
import { html } from './html.js';

const RULES = [
  ['Reserve in advance', 'Book at least one calendar day in advance. The room is reserved on a first-come, first-served basis.'],
  ['Bocal notification', 'Bocal sees your reservation on the staff page straight away.'],
  ['Collect the key 30 minutes before', 'Visit the Bocal with your booking and collect the key.'],
  ['Return the key immediately afterward', 'Return the key to Bocal as soon as your interview finishes.'],
  ['Cancel if you cannot come', 'Cancel your booking before it starts, so that someone else can use the room.']
];

export const rulesList = () => html`
  <div class="rules-list">${RULES.map(([title, text], i) => html`
    <div class="rule">
      <span class="rule-icon">0${i + 1}</span>
      <div><strong>${title}</strong><p>${text}</p></div>
    </div>`)}
  </div>`;

export function showRules() {
  openDialog('Interview room rules', html`
    ${rulesList()}
    <div class="dialog-actions">
      <button type="button" class="primary" data-action="close-dialog">Got it</button>
    </div>`);
}
