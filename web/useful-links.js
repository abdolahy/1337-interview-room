import { openDialog } from './dialog.js';
import { html } from './html.js';
import { icon } from './icons.js';

const LINKS = [
  { title: 'Attendo', text: 'Attendance, meals and student news', url: 'https://attendo.1337.ma/' },
  { title: 'Supervisor', text: 'Campus supervision', url: 'https://supervisor.1337.ma/' },
  { title: 'Tobis', text: 'Book a seat on the campus bus', url: 'https://tobis.1337.ma/' },
  { title: '1337 Alumni', text: 'The network of 1337 graduates', url: 'https://alumni.1337.ma/' }
];

export function showUsefulLinks() {
  openDialog('Useful links', html`
    <div class="useful-links">${LINKS.map(link => html`
      <a class="useful-link" href="${link.url}" target="_blank" rel="noopener noreferrer">
        <span><strong>${link.title}</strong><small>${link.text}</small></span>
        ${icon('external')}
      </a>`)}
    </div>`);
}
