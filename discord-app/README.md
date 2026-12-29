# 1337 Reservations — Discord integration

This is the source and registration utility for a Discord application, not a registered Discord app yet. Keep the demo private. Do not install it into the real campus server until authorized by Bocal.

Students use /reserve in the designated channel and paste:
```
studentlogin
4:00pm -> 5:00pm
1hr
30 dec 2026
```
An optional "hello <@...>" first line is accepted and ignored. Replies are private. The shared server checks calendar-day advance notice, exact matching duration, 15-minute increments, always-available room schedule, and conflicts atomically. A booking for tomorrow records advance notice immediately; otherwise use /room-notify the day before. /room-cancel releases an unstarted booking. /room-reminder can re-enable a DM reminder. Staff sees submitted login and reservation in the web records, marked Discord/unverified until checked by Bocal. Discord does not read message history, student directory, Intra API, website staff records, or other students' bookings. The student role is configured by Bocal, not verified against Intra. A student may still misstate a login; staff must verify it at pickup. Discord bookings are managed with their Discord reference, not automatically linked to a 42 web account.

## Test-server installation (requires permission)
1. Create the application in https://discord.com/developers/applications. Copy its application ID and public key. Create a bot for reminder delivery and command registration. Leave all privileged intents OFF. Install it in a **test** guild using the applications.commands and bot scopes with zero server permission bitmask. Restrict command access to the test student role and designated channel. Do not grant Administrator, Manage Messages, Read Message History, or View Channels beyond the channel configuration. No gateway connection is needed.
2. Configure a public HTTPS Worker endpoint running this repository with its database, migrations 0000–0004, and DEMO_MODE=1 for synthetic data. The existing owner-private hosted site cannot accept ordinary Discord callbacks without an appropriate public endpoint; do not make its dashboard public merely to enable the bot. Keep DISCORD_ENABLED unset until configured. Set secrets through the host's environment/secret manager, never commit them:
   - DISCORD_ENABLED=1
   - DISCORD_PUBLIC_KEY (Discord application's 32-byte hex verification key)
   - DISCORD_GUILD_ID, DISCORD_CHANNEL_ID, DISCORD_STUDENT_ROLE_ID
   - DISCORD_DATA_KEY (unique random 32-byte hex secret, protects pseudonymous ownership and encrypted reminder recipient)
   - DISCORD_BOT_TOKEN (optional for reminders; registration script also uses it)
   - DISCORD_REMINDER_JOB_SECRET (random high-entropy bearer secret)
   - DISCORD_STAFF_WEBHOOK (optional staff-only channel webhook URL, no student identity included in message)
3. Set Interactions Endpoint URL to the HTTPS host plus /discord/interactions. Discord validates signed PING. Run `node discord-app/register.mjs` with DISCORD_APPLICATION_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN in the environment. The script registers only these four commands for the application in the chosen guild. Do not share the bot token.
4. Configure an authorized unattended scheduler to POST /discord/reminders every 5 minutes, with Authorization: Bearer <DISCORD_REMINDER_JOB_SECRET>. In test mode the job never sends live DMs or webhooks. In production reminders are DM-only, about 60 minutes before start, with limited retries; users who block DMs may miss the reminder. Recipients are encrypted at rest, and deleted once sent, cancelled or expired. No raw Discord ID or names are stored in staff records. Only the voluntarily submitted Intra login and booking details are recorded. The HMAC-derived owner identifier is retained on the booking for authorization and is not a Discord ID.
5. Before any real rollout, Bocal must approve data retention, role and channel restrictions, deployment, staff-only notices, verification at pickup, and test live DM delivery in a test server. Student and staff accounts remain separate. Do not use real students while reviewing.
