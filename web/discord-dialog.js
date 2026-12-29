import { post } from './api.js';
import { DISCORD_APP_ID, IS_DEMO } from './config.js';
import { openDialog, showToast } from './dialog.js';
import { byId } from './dom.js';
import { html } from './html.js';

const INSTALL_URL = `https://discord.com/oauth2/authorize?client_id=${DISCORD_APP_ID}`;

const connectStep = html`
  <p>2. Get a code, then type <strong>/room-connect</strong> in any Discord chat and enter it. This proves that you are a 1337 student. Never give the code to anyone.</p>
  <p id="discord-code"><button type="button" class="secondary" data-action="get-discord-code">Get a code</button></p>`;

export async function getDiscordCode() {
  try {
    const { code, minutes } = await post('discord-code', {});
    byId('discord-code').innerHTML = html`<strong class="connect-code">${code}</strong> Works once, for ${minutes} minutes.`;
  } catch (error) {
    showToast(error.message, { isError: true });
  }
}

export function showDiscord() {
  openDialog('Reserve from Discord', html`
    <p>1. Choose Add to Discord, then add the app to your account and authorize it.</p>
    ${!IS_DEMO && connectStep}
    <p>${IS_DEMO ? '2' : '3'}. In any Discord chat, type <strong>/reserve</strong> and send it.</p>
    <p>${IS_DEMO ? '3' : '4'}. Fill in the form with your ${IS_DEMO && 'Intra login, '}time, duration and date, one on each line:</p>
    <pre class="example">${IS_DEMO && 'yourlogin\n'}4:00pm -> 5:00pm
1hr
30 dec</pre>
    <p>The bot reminds you 30 minutes before. To cancel your last reservation, use <strong>/room-cancel</strong>.</p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-dialog">Close</button>
      <a class="primary" href="${INSTALL_URL}" target="_blank" rel="noopener noreferrer">Add to Discord</a>
    </div>`);
}
