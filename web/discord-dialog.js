import { DISCORD_APP_ID } from './config.js';
import { openDialog } from './dialog.js';
import { html } from './html.js';

const INSTALL_URL = `https://discord.com/oauth2/authorize?client_id=${DISCORD_APP_ID}`;

export function showDiscord() {
  openDialog('Reserve from Discord', html`
    <p>1. Choose Add to Discord, then add the app to your account and authorize it.</p>
    <p>2. In any Discord chat, type <strong>/reserve</strong> and send it.</p>
    <p>3. Fill in the form with your Intra login, time, duration and date, one on each line:</p>
    <pre class="example">yourlogin
4:00pm -> 5:00pm
1hr
30 dec</pre>
    <p>The bot reminds you 30 minutes before. To cancel your last reservation, use <strong>/room-cancel</strong>.</p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Close</button>
      <a class="primary" href="${INSTALL_URL}" target="_blank" rel="noopener noreferrer">Add to Discord</a>
    </div>`);
}
