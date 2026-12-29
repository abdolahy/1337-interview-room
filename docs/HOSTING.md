# Hosting a test version

This puts the test accounts online behind one shared password. It is for trying the app, not for real reservations: anyone with the password can sign in as staff.

| | |
| --- | --- |
| Node | 22.13 or newer |
| Start command | `npm run host` |
| Permanent disk | One, mounted at `/data` for example. The bookings and seven daily backups are stored there |
| Health check | `/healthz`, which needs no password |
| Copies | Only one, because the database is a file |

The host must provide HTTPS. The server listens on all addresses, on the port in `PORT`.

## Settings

| Setting | Meaning |
| --- | --- |
| `SITE_PASSWORD` | Required. At least 12 characters. Changing it signs everyone out |
| `PORT` | Required. Railway sets it |
| `SITE_HOST` | Required. The site's public name, without `https://`. On Railway it defaults to the generated domain |
| `DATA_DIR` | Required. The folder of the permanent disk. On Railway it defaults to the volume |
| `SAMPLE_BOOKINGS` | Optional. `1` adds made-up bookings, once, for the past three weeks up to the next one and a half |

The site does not start when a required one is missing. Set them at the host, never in the repository. Without `SAMPLE_BOOKINGS`, a new site starts empty.

## Discord bot

The bot stays off unless `DISCORD_BOT_TOKEN`, `DISCORD_DATA_KEY` and `DISCORD_GUILD_ID` are all set. The site password does not protect Discord, so the bot must be limited to one server, where only invited people can book.

Only one copy of the bot may run. While it runs on your computer, it uses the database there, so its bookings do not appear on the hosted site. To move it:

1. Stop the app on your computer, and remove `DISCORD_BOT_TOKEN` from its `.env`.
2. Add the three settings at the host and restart the site.
