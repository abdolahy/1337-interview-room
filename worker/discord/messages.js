import { isRateLimited } from '../rate-limit.js';
import { hasDataKey, isAllowedPlace, isDiscordId, MAX_PER_MINUTE } from './config.js';
import { reserveFromText } from './reserve.js';

const MAX_MESSAGE_LENGTH = 300;

/**
 * Answers a reservation written as a normal message, or returns null when the
 * message is not for the bot. Without the Message Content intent, Discord only
 * shares the text of direct messages and of messages that mention the bot.
 */
export async function answerMessage(env, message, botId) {
  const { author, content, guild_id: guildId, channel_id: channelId, member } = message;
  if (!hasDataKey(env) || !author || author.bot || !isDiscordId(author.id)) return null;
  const isForBot = !guildId || message.mentions?.some(user => user.id === botId);
  if (!isForBot || !content?.trim()) return null;
  // No answer, so that a flood of messages does not cause a flood of replies.
  if (isRateLimited(`discord:${author.id}`, MAX_PER_MINUTE)) return null;

  if (!isAllowedPlace(env, { guildId, channelId, roles: member?.roles })) {
    return 'You can only book from the booking channel, with the student role.';
  }
  if (content.length > MAX_MESSAGE_LENGTH) return 'That message is too long.';
  try {
    return await reserveFromText(env, { discordId: author.id, requestId: message.id, text: content, isDirectMessage: !guildId });
  } catch {
    return 'That did not work. Try again, or ask Bocal.';
  }
}
