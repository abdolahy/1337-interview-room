// The staff page: filters and the table of who booked and when.

import { emptyState, pageIntro, statusBadge } from './components.js';
import { byId, setContent } from './dom.js';
import { formatDay, formatRange } from './format.js';
import { html } from './html.js';
import { filterRecords, toCsv } from './records-data.js';

const STATUS_OPTIONS = {
  all: 'All bookings',
  active: 'Upcoming',
  cancelled: 'Cancelled'
};

// `student` is the search on the staff calendar; the others filter the records.
export const NO_FILTERS = { student: '', text: '', status: 'all', day: '' };

export function renderRecords(main, state) {
  const { text, status, day } = state.filters;
  setContent(main, html`
    ${pageIntro('Reservation records')}
    <section class="panel records-panel">
      <div class="card-head">
        <h2>Reservation records</h2>
        <button type="button" class="secondary" data-action="export-csv">Export CSV</button>
      </div>
      <div class="filter-row">
        <input data-filter="text" aria-label="Search by Intra login or date" placeholder="Search by Intra login or date" value="${text}">
        <select data-filter="status" aria-label="Filter by status" style="width:auto">
          ${Object.entries(STATUS_OPTIONS).map(([value, label]) => html`
            <option value="${value}" ${value === status && 'selected'}>${label}</option>`)}
        </select>
        <input type="date" data-filter="day" aria-label="Filter by interview date" style="flex:0 1 155px;min-width:145px" value="${day}">
      </div>
      <div class="table-wrap" id="record-rows"></div>
    </section>`);
  updateRecords(state);
}

/** Updates the data only, leaving the filters as the user has them. */
export function updateRecords({ records, filters, now }) {
  const rows = filterRecords(records, filters, now);
  setContent(byId('record-rows'), rows.length
    ? recordsTable(rows)
    : emptyState('No matching reservations'));
}

const recordsTable = rows => html`
  <table class="records-table">
    <thead><tr><th>Student</th><th>Date</th><th>Time</th></tr></thead>
    <tbody>${rows.map(row => html`
      <tr>
        <td><strong>${row.login}</strong></td>
        <td>${formatDay(row.day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</td>
        <td>${formatRange(row)} ${row.cancelled_at && statusBadge('Cancelled', 'bad')}</td>
      </tr>`)}
    </tbody>
  </table>`;

/** Downloads the records that match the current filters. */
export function exportCsv({ records, filters, now }) {
  const csv = toCsv(filterRecords(records, filters, now));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = '1337-interview-room-records.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
