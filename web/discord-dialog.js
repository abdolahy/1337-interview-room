import { DISCORD_APP_ID } from './config.js';
import { openDialog } from './dialog.js';
import { html } from './html.js';

const INSTALL_URL = `https://discord.com/oauth2/authorize?client_id=${DISCORD_APP_ID}`;

export function showDiscord() {
  openDialog('Book from Discord', html`
    <p>1. Click Add to Discord and add the bot to your account.</p>
    <p>2. Send <strong>/reserve</strong> in any chat.</p>
    <p>3. Fill in the form, one thing on each line: your login, the time, how long and the date.</p>
    <pre class="example">yourlogin
4:00pm -> 5:00pm
1hr
30 dec</pre>
    <p>The bot messages you 30 minutes before. <strong>/room-cancel</strong> cancels your last booking.</p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Close</button>
      <a class="primary" href="${INSTALL_URL}" target="_blank" rel="noopener noreferrer">Add to Discord</a>
    </div>`);
}
