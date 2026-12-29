import { NO_SHOW_GRACE_MINUTES } from '../shared/rules.js';
import { openDialog } from './dialog.js';
import { html } from './html.js';

const RULES = [
  ['Reserve in advance', 'Book at least one calendar day in advance, except for time that reopens the same day after a no-show. The room is reserved on a first-come, first-served basis.'],
  ['Bocal notification', 'Bocal is notified automatically when you reserve.'],
  ['Collect the key 30 minutes before', 'Visit the Bocal with your booking and collect the key. Staff record the actual handover time.'],
  ['Return the key immediately afterward', 'Return the key to Bocal as soon as your interview finishes.'],
  ['Cancel if you cannot come', `If the key is not collected within ${NO_SHOW_GRACE_MINUTES} minutes of the start, the booking is recorded as a no-show and the rest of the time opens to others.`]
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
