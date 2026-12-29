import { fromHex } from '../bytes.js';

export const isDiscordReady = env =>
  env.DISCORD_ENABLED === '1'
  && Boolean(env.DISCORD_PUBLIC_KEY && env.DISCORD_GUILD_ID && env.DISCORD_CHANNEL_ID && env.DISCORD_STUDENT_ROLE_ID)
  && fromHex(env.DISCORD_DATA_KEY)?.length === 32;

export const areRemindersEnabled = env =>
  Boolean(env.DISCORD_BOT_TOKEN && env.DISCORD_REMINDER_JOB_SECRET);

export const isDiscordId = value => /^\d{16,22}$/.test(value || '');
