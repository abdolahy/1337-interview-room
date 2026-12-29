// Registers the app's commands with Discord: npm run discord:register
// Run it once, and again whenever the commands below change.

const DISCORD_API = 'https://discord.com/api/v10';
const token = process.env.DISCORD_BOT_TOKEN;
if (!token) throw new Error('Set DISCORD_BOT_TOKEN in .env first.');

const reference = {
  name: 'reference',
  description: 'Reservation reference from your booking confirmation',
  type: 3, // text
  required: true
};
const everywhere = {
  type: 1, // slash command
  integration_types: [0, 1], // added to a server, or to a personal account
  contexts: [0, 1, 2] // servers, direct messages with the bot, other direct messages
};
const commands = [
  { ...everywhere, name: 'reserve', description: 'Reserve the interview room' },
  { ...everywhere, name: 'room-cancel', description: 'Cancel your own upcoming reservation', options: [reference] },
  { ...everywhere, name: 'room-reminder', description: 'Turn on your private reminder', options: [reference] }
];

async function callDiscord(path, options = {}) {
  const response = await fetch(DISCORD_API + path, {
    ...options,
    headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' }
  });
  if (!response.ok) throw new Error(`Discord answered ${response.status}: ${await response.text()}`);
  return response.json();
}

const app = await callDiscord('/applications/@me');
// PUT replaces the whole list, so commands removed above also disappear from Discord.
const registered = await callDiscord(`/applications/${app.id}/commands`, {
  method: 'PUT',
  body: JSON.stringify(commands)
});
console.log(`${app.name}: registered ${registered.map(command => `/${command.name}`).join(', ')}.`);
