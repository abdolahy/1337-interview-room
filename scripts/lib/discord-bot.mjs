// Keeps the Discord bot online while the app runs. The connection is outgoing, so
// booking from Discord works without a public address. It uses no privileged intents.

import { hasDataKey } from '../../worker/discord/config.js';
import { postAsBot } from '../../worker/discord/client.js';
import { answerInteraction } from '../../worker/discord/interactions.js';
import { answerMessage } from '../../worker/discord/messages.js';
import { sendDueReminders } from '../../worker/discord/reminders.js';

const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
const GUILD_MESSAGES = 1 << 9;
const DIRECT_MESSAGES = 1 << 12;
const MAX_RETRY_MS = 60_000;
const REMINDER_CHECK_MS = 60_000;

// Gateway operation codes.
const EVENT = 0;
const HEARTBEAT = 1;
const IDENTIFY = 2;
const RECONNECT = 7;
const INVALID_SESSION = 9;
const HELLO = 10;
const HEARTBEAT_ACK = 11;

/** Close codes that retrying cannot fix, such as a wrong token. */
const FATAL_CLOSE_CODES = [4004, 4010, 4011, 4012, 4013, 4014];

export function startDiscordBot(env) {
  if (!hasDataKey(env)) {
    console.error('Discord bot is off: DISCORD_DATA_KEY must be 64 hex characters.');
    return;
  }
  let failures = 0;
  const connect = () => openConnection(env, {
    onReady: name => {
      failures = 0;
      console.log(`Discord bot is online as ${name}.`);
    },
    onClose: code => {
      if (FATAL_CLOSE_CODES.includes(code)) {
        console.error(`Discord bot is off: Discord refused the connection (${code}). Check DISCORD_BOT_TOKEN.`);
        return;
      }
      setTimeout(connect, Math.min(1000 * 2 ** failures++, MAX_RETRY_MS));
    }
  });
  connect();

  const remind = () => sendDueReminders(env).catch(error => console.error('Reminders failed:', error.name));
  remind();
  setInterval(remind, REMINDER_CHECK_MS);
}

function openConnection(env, { onReady, onClose }) {
  const socket = new WebSocket(GATEWAY);
  let botId = null;
  let sequence = null;
  let heartbeat = null;
  let isAlive = true;
  const send = (op, d) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ op, d }));
  };

  socket.addEventListener('message', ({ data }) => {
    const { op, d, s, t } = JSON.parse(data);
    if (s) sequence = s;
    if (op === HELLO) {
      heartbeat = setInterval(() => {
        // No answer since the last heartbeat means the connection is dead.
        if (!isAlive) return socket.close();
        isAlive = false;
        send(HEARTBEAT, sequence);
      }, d.heartbeat_interval);
      send(IDENTIFY, {
        token: env.DISCORD_BOT_TOKEN,
        intents: GUILD_MESSAGES | DIRECT_MESSAGES,
        properties: { os: process.platform, browser: '1337-reservations', device: '1337-reservations' }
      });
    } else if (op === HEARTBEAT_ACK) {
      isAlive = true;
    } else if (op === HEARTBEAT) {
      send(HEARTBEAT, sequence);
    } else if (op === RECONNECT || op === INVALID_SESSION) {
      socket.close();
    } else if (op === EVENT && t === 'READY') {
      botId = d.user.id;
      onReady(d.user.username);
    } else if (op === EVENT) {
      // Never log the event itself: it contains what a student wrote.
      handleEvent(env, t, d, botId).catch(error => console.error('Discord reply failed:', error.name));
    }
  });
  socket.addEventListener('close', ({ code }) => {
    clearInterval(heartbeat);
    onClose(code);
  });
  // A failed connection also fires 'close', which schedules the retry.
  socket.addEventListener('error', () => {});
}

export async function handleEvent(env, type, data, botId) {
  if (type === 'INTERACTION_CREATE') {
    return deliver(env, `/interactions/${data.id}/${data.token}/callback`, await answerInteraction(env, data));
  }
  if (type === 'MESSAGE_CREATE') {
    const content = await answerMessage(env, data, botId);
    if (content) {
      return deliver(env, `/channels/${data.channel_id}/messages`, {
        content,
        message_reference: { message_id: data.id, fail_if_not_exists: false },
        allowed_mentions: { parse: [], replied_user: true }
      });
    }
  }
}

async function deliver(env, path, body) {
  const response = await postAsBot(env, path, body);
  if (!response.ok) console.error(`Discord did not accept a reply (${response.status}).`);
}
