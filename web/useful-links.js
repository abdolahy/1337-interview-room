import { openDialog } from './dialog.js';
import { html } from './html.js';
import { icon } from './icons.js';

const LINKS = [
  { icon: 'check', title: 'Attendo', text: 'Track attendance, campus meals and student updates.', url: 'https://attendo.1337.ma/' },
  { icon: 'person', title: 'Supervisor', text: 'Access the campus supervision portal.', url: 'https://supervisor.1337.ma/' },
  { icon: 'bus', title: 'Tobis', text: 'Reserve your seat on the campus bus.', url: 'https://tobis.1337.ma/' },
  { icon: 'graduate', title: '1337 Alumni', text: 'Meet graduates and find opportunities.', url: 'https://alumni.1337.ma/' }
];

export function showUsefulLinks() {
  openDialog('Other useful links', html`
    <div class="useful-links">${LINKS.map(link => html`
      <a class="useful-link" href="${link.url}" target="_blank" rel="noopener noreferrer">
        ${icon(link.icon)}
        <span><strong>${link.title}</strong><small>${link.text}</small></span>
        ${icon('external')}
      </a>`)}
    </div>`);
}
