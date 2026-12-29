import { openDialog } from './dialog.js';
import { html } from './html.js';

const LINKS = [
  { icon: '✓', title: 'Attendo', text: 'Track attendance, campus meals and student updates.', url: 'https://attendo.1337.ma/' },
  { icon: '♙', title: 'Supervisor', text: 'Access the campus supervision portal.', url: 'https://supervisor.1337.ma/' },
  { icon: '🚌', title: 'Tobis', text: 'Reserve your seat on the campus bus.', url: 'https://tobis.1337.ma/' }
];

export function showUsefulLinks() {
  openDialog('Other useful links', html`
    <div class="useful-links">${LINKS.map(link => html`
      <a class="useful-link" href="${link.url}" target="_blank" rel="noopener noreferrer">
        <span class="app-icon" aria-hidden="true">${link.icon}</span>
        <span><strong>${link.title}</strong><small>${link.text}</small></span>
        <span class="external-icon" aria-hidden="true">↗</span>
      </a>`)}
    </div>`);
}
