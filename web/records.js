// The staff page: key summary, filters and the table of reservations.

import { isKeyCollectable, isKeyMissed, KEY_LEAD_MINUTES } from '../shared/rules.js';
import { cancelButton, emptyState, pageIntro, statusBadge } from './components.js';
import { openDialog } from './dialog.js';
import { byId, setContent } from './dom.js';
import { formatRange, formatTimestamp } from './format.js';
import { html } from './html.js';
import { attendanceTotals, currentKeyHolder, filterRecords, toCsv } from './records-data.js';

const STATUS_OPTIONS = {
  all: 'All statuses',
  active: 'Active',
  collected: 'Key collected',
  noshow: 'No-shows',
  past: 'Past interviews',
  cancelled: 'Cancelled'
};

export const NO_FILTERS = { text: '', status: 'all', day: '' };

export function renderRecords(main, state) {
  const { text, status, day } = state.filters;
  setContent(main, html`
    ${pageIntro('Reservation records')}
    <div class="key-summary" id="key-summary"></div>
    <section class="panel records-panel">
      <div class="filter-row">
        <input data-filter="text" aria-label="Search by Intra login or date" placeholder="Search by Intra login or date" value="${text}">
        <select data-filter="status" aria-label="Filter by status" style="width:auto">
          ${Object.entries(STATUS_OPTIONS).map(([value, label]) => html`
            <option value="${value}" ${value === status && 'selected'}>${label}</option>`)}
        </select>
        <input type="date" data-filter="day" aria-label="Filter by interview date" style="flex:0 1 155px;min-width:145px" value="${day}">
        <button type="button" class="secondary" data-action="export-csv">Export CSV</button>
      </div>
      <div class="table-wrap" id="record-rows"></div>
    </section>`);
  updateRecords(state);
}

/** Updates the data only, leaving the filters as the user has them. */
export function updateRecords({ records, filters, now }) {
  const rows = filterRecords(records, filters, now);
  setContent(byId('key-summary'), keySummary(currentKeyHolder(records)));
  setContent(byId('record-rows'), rows.length
    ? recordsTable(rows, attendanceTotals(records, now), now)
    : emptyState('No matching reservations'));
}

const keySummary = holder => html`
  <span>Last recorded key holder:</span> <strong>${holder ? holder.login : 'None recorded'}</strong>
  ${holder && html`<span>· ${formatTimestamp(holder.collected_at)}</span>`}`;

const recordsTable = (rows, totals, now) => html`
  <table class="records-table">
    <thead><tr><th>Student</th><th>Interview</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody>${rows.map(row => html`
      <tr>
        <td><strong>${row.login}</strong>${totalsNote(totals.get(row.uid))}</td>
        <td>${row.day}<small>${formatRange(row)} · ${row.end - row.start} min</small></td>
        <td>${statusBadge(row, now)}</td>
        <td>
          <div class="action-row">
            ${collectButton(row, now)}${cancelButton(row, now)}${correctButton(row, now)}
            <button type="button" class="secondary" data-action="show-activity" data-id="${row.id}">Activity</button>
          </div>
        </td>
      </tr>`)}
    </tbody>
  </table>`;

const count = (number, noun) => number > 0 && `${number} ${noun}${number === 1 ? '' : 's'}`;

function totalsNote({ noShows, lateCancellations }) {
  const parts = [count(noShows, 'no-show'), count(lateCancellations, 'late cancellation')].filter(Boolean);
  return parts.length > 0 && html`<small>${parts.join(' · ')}</small>`;
}

const correctButton = (row, now) => isKeyMissed(row, now) && html`
  <button type="button" class="secondary" data-action="open-correction" data-id="${row.id}">Correct</button>`;

function collectButton(row, now) {
  if (row.cancelled_at || row.collected_at || row.day < now.day) return null;
  const locked = !isKeyCollectable(row, now) && html`
    disabled title="Opens ${KEY_LEAD_MINUTES} minutes before the interview and closes when it ends"`;
  return html`
    <button type="button" class="secondary" data-action="collect" data-id="${row.id}" ${locked}>Collect key</button>`;
}

export function openCorrectionDialog(record) {
  const choice = (attendance, label) => html`
    <button type="button" class="secondary" data-action="correct-attendance" data-id="${record.id}" data-attendance="${attendance}">${label}</button>`;

  openDialog('Correct no-show', html`
    <p>${record.login} · ${record.day} · ${formatRange(record)}</p>
    <div class="dialog-actions" style="flex-wrap:wrap">
      ${choice('attended', 'Student attended')}
      ${choice('excused', 'Excuse absence')}
      ${record.attendance && choice('', 'Restore no-show')}
    </div>`);
}

const CORRECTION_LABELS = {
  attended: 'No-show corrected: student attended',
  excused: 'No-show corrected: absence excused'
};

export function showActivity(record) {
  const events = [
    { at: record.created_at, label: 'Reservation created', by: record.login },
    { at: record.notified_at, label: 'Bocal notified', by: record.login },
    { at: record.collected_at, label: 'Key collected', by: record.collector_login || 'Staff (not recorded)' },
    { at: record.cancelled_at, label: 'Reservation cancelled', by: record.canceller_login || 'Not recorded' },
    { at: record.attendance_at, label: CORRECTION_LABELS[record.attendance], by: record.corrector_login || 'Not recorded' }
  ].filter(event => event.at).sort((a, b) => a.at.localeCompare(b.at));

  openDialog('Reservation activity', html`
    <p>${record.login} · ${record.day} · ${formatRange(record)}</p>
    <div class="activity-list">${events.map(({ at, label, by }) => html`
      <div class="record"><div><strong>${label}</strong><small>${formatTimestamp(at)} · ${by}</small></div></div>`)}
    </div>`);
}

/** Downloads the records that match the current filters. */
export function exportCsv({ records, filters, now }) {
  const csv = toCsv(filterRecords(records, filters, now), now);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = '1337-interview-room-records.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
