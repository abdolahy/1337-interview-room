# Discord booking

Students who add the Discord app can reserve the room by writing to it. The same rules apply as on the website, and both share one calendar.

## How to book

Send the bot a direct message, or mention it in a server:

```text
hello @the-bot
yourlogin
4:00pm -> 5:00pm
1hr
30 dec
```

The first line is optional. The others are the Intra login, the time range, the duration and the date. A date without a year means its next occurrence. `/reserve` opens the same request as a private form.

The bot replies with a confirmation, or says which rule was not met. For example: "Book at least one calendar day before the interview."

| Command | What it does |
| --- | --- |
| `/reserve` | Opens the reservation form |
| `/room-connect` | Connects your 42 account with a code from the site |
| `/room-cancel` | Cancels the upcoming booking you made last |

The bot sends a direct message when you book and another 30 minutes before the interview. If Discord does not let it message you, the reply says so. No reminder is sent for a cancelled booking.

Command replies are private. In a server, a written message and its reply are visible to everyone in that channel, so use a direct message or `/reserve` to keep a booking private.

## Limits to know

- **Test accounts:** Discord cannot confirm an Intra login, so staff records mark these bookings "Discord, unverified". A Discord account books under one login. To correct a wrong one, cancel its upcoming reservations with `/room-cancel` and book again. After an interview has taken place, the login can no longer change.
  These bookings are not linked to the student's website account. Cancel them in Discord or ask staff.
- **With [42 sign-in](../docs/TECHNICAL.md#42-sign-in):** students must connect their 42 account with `/room-connect` before they can book, so only 1337 students can. The login line is not needed, and their bookings also appear on the site.
- With test accounts, anyone who adds the app can book. Use the optional settings below to limit it to a server, channel or role.
- The bot is online only while the app is running.

## Setup

1. Create an application in the [Discord developer portal](https://discord.com/developers/applications). Keep all privileged intents off and leave the Interactions Endpoint URL empty.
2. Under **Installation**, allow both user and server installs. For servers, use the scopes `applications.commands` and `bot`, with permission to view channels and send messages.
3. Run `npm run discord:setup` and paste the bot token when asked. It checks the token, saves it in `.env`, which Git ignores, and registers the commands. Never share the token.
4. Run `npm start`. The terminal shows when the bot is online.

Do not add the app to the real campus server before Bocal approves it.

Optional settings, in `.env`:

| Setting | Effect |
| --- | --- |
| `DISCORD_GUILD_ID` | Only this server can book, and direct messages are refused |
| `DISCORD_CHANNEL_ID` | Only this channel can book |
| `DISCORD_STUDENT_ROLE_ID` | Only members with this role can book |

## Privacy

- The bot requests no privileged intents. Discord only shares messages sent to it or mentioning it, not channel history or the member list.
- Discord IDs are not stored in readable form. A booking's owner is a keyed hash, and a reminder's recipient is encrypted and deleted once the reminder is sent, missed or cancelled.
- Changing `DISCORD_DATA_KEY` makes earlier Discord bookings impossible to cancel from Discord.

## Hosted alternative

A Workers host cannot keep a bot connection open. There, Discord can call the site instead: set `DISCORD_ENABLED=1` and `DISCORD_PUBLIC_KEY`, and set the Interactions Endpoint URL to `https://<host>/discord/interactions`. Every request's signature is checked. Commands work this way, but written messages do not.

Reminders there need a scheduler that sends `POST /discord/reminders` every five minutes with the header `Authorization: Bearer <DISCORD_REMINDER_JOB_SECRET>`. `DISCORD_STAFF_WEBHOOK` can post each new booking's time, without the student's name, to a staff channel.
