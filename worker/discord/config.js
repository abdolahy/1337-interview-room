import { fromHex } from '../bytes.js';

/** Requests that one Discord account may send. */
export const MAX_PER_MINUTE = 10;

/** Needed to store who owns a Discord booking without storing their ID. */
export const hasDataKey = env => fromHex(env.DISCORD_DATA_KEY)?.length === 32;

/**
 * The public ID that Discord's install link needs, or '' when the bot is off. It is
 * the first part of the bot token; the secret parts never leave the server.
 */
export function publicAppId(env) {
  try {
    const id = atob(env.DISCORD_BOT_TOKEN.split('.')[0]);
    return hasDataKey(env) && isDiscordId(id) ? id : '';
  } catch {
    return '';
  }
}

/** Whether Discord may call this server's public address. */
export const isEndpointEnabled = env =>
  env.DISCORD_ENABLED === '1' && Boolean(env.DISCORD_PUBLIC_KEY) && hasDataKey(env);

export const areRemindersEnabled = env =>
  Boolean(env.DISCORD_BOT_TOKEN && env.DISCORD_REMINDER_JOB_SECRET);

export const isDiscordId = value => /^\d{16,22}$/.test(value || '');

/**
 * Anyone who has added the app may book, unless it is limited to a server,
 * channel or role with the optional settings below.
 */
export const isAllowedPlace = (env, { guildId, channelId, roles }) =>
  (!env.DISCORD_GUILD_ID || guildId === env.DISCORD_GUILD_ID)
  && (!env.DISCORD_CHANNEL_ID || channelId === env.DISCORD_CHANNEL_ID)
  && (!env.DISCORD_STUDENT_ROLE_ID || Boolean(roles?.includes(env.DISCORD_STUDENT_ROLE_ID)));
