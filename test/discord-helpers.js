import { OWNER_EMAIL, createSite } from './helpers.js';

export const MEMBER = { user: { id: '111111111111111111' }, roles: ['student-role'] };

const toHex = bytes => Buffer.from(bytes).toString('hex');
const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);

export const DISCORD_ENV = {
  DISCORD_ENABLED: '1',
  DISCORD_PUBLIC_KEY: toHex(await crypto.subtle.exportKey('raw', keys.publicKey)),
  DISCORD_DATA_KEY: 'a'.repeat(64),
  DISCORD_GUILD_ID: 'guild',
  DISCORD_CHANNEL_ID: 'channel',
  DISCORD_STUDENT_ROLE_ID: 'student-role',
  DISCORD_BOT_TOKEN: 'mock-token',
  DISCORD_REMINDER_JOB_SECRET: 'mock-secret',
  INITIAL_STAFF_EMAIL: OWNER_EMAIL
};

/** A site that receives interactions signed the way Discord signs them. */
export function createDiscordSite(t, settings = { DEMO_MODE: '1' }) {
  const site = createSite(t, { ...DISCORD_ENV, ...settings });
  // Discord accepts every direct message, unless a test replaces this.
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id: '444444444444444444' }));
  let lastId = 100000000000000000n;

  const interact = async (data, signing = {}) => {
    lastId += 1n;
    const body = JSON.stringify({
      id: String(lastId), guild_id: 'guild', channel_id: 'channel', member: MEMBER, ...data
    });
    const sentAt = signing.sentAt ?? String(Math.floor(Date.now() / 1000));
    const signature = await crypto.subtle.sign(
      'Ed25519', keys.privateKey, new TextEncoder().encode(sentAt + body)
    );
    return site.send('/discord/interactions', {
      method: 'POST',
      headers: {
        'x-signature-ed25519': signing.signature ?? toHex(signature),
        'x-signature-timestamp': sentAt
      },
      body
    });
  };
  const replyTo = async data => (await (await interact(data)).json()).data;
  const command = (name, extra = {}) => replyTo({ type: 2, data: { name }, ...extra });
  const reserve = (lines, extra = {}) => replyTo({
    type: 5,
    data: {
      custom_id: 'room-reservation-v1',
      components: [{ components: [{ custom_id: 'request', value: lines.join('\n') }] }]
    },
    ...extra
  });
  return { ...site, interact, command, reserve };
}
