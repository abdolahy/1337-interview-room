# Technical guide

## Technologies

| Part | Technology | Why |
| --- | --- | --- |
| Web pages | HTML, CSS and JavaScript modules | Small enough not to need a framework |
| Server | JavaScript in the Cloudflare Workers style: a `fetch(request, env)` function built on web standards | Runs locally on Node.js and can be deployed to a Workers host |
| Database | SQL on SQLite. The code uses the Cloudflare D1 interface, which is SQLite based | One file locally, a managed database when deployed |
| Local server | Node.js built-in `http` and `node:sqlite` | Nothing to install |
| Sign-in | 42 Intra OAuth 2.0, or test accounts in demo mode | Students and staff already have Intra accounts |
| Installable app | Web app manifest and a small service worker | Opens from its own icon. The service worker only shows an offline page and stores no data |
| Discord (optional) | A bot connected through Node.js' built-in WebSocket, and slash commands | Works without a public address |
| Tests | Node.js built-in test runner | Nothing to install |

The project has **no npm dependencies**. `package.json` only defines commands and the Node.js version.

42 Intra sign-in is written but not in use, because it needs an approved Intra application. The Discord bot runs only when its token is set. The automated tests simulate both services.

## How it fits together

```text
Browser (web/)  ──►  Server (worker/)  ──►  SQLite / D1
                          ▲
Discord commands ─────────┘
        shared/ holds the date and room rules used by both browser and server
```

The browser asks the server for data and draws the page. The browser hides actions that are not allowed, but the server checks every rule again, so changing the page cannot bypass one.

## Project structure

| Path | Responsibility |
| --- | --- |
| `web/` | Page, styles and browser modules |
| `shared/time.js` | Campus time and date helpers |
| `shared/rules.js` | Booking, cancellation and key collection rules |
| `worker/index.js` | Sends each request to the right part |
| `worker/api.js` | API routes and who may use them |
| `worker/bookings.js` | Database access, creating and cancelling bookings |
| `worker/auth/` | 42 Intra sign-in, test accounts and sessions |
| `worker/discord/` | Discord bookings, commands, reminders and staff notices |
| `drizzle/` | Database migrations, applied in order |
| `scripts/` | Build, local review server, Discord bot connection, sample data and reset |
| `test/` | Automated tests |

`npm run build` bundles `web/` and `shared/` into `worker/assets.generated.js`. It runs automatically before starting or testing.

## API

| Route | Who | Purpose |
| --- | --- | --- |
| `GET /api/session` | Signed in | Current account and campus time |
| `GET /api/calendar?from=YYYY-MM-DD` | Signed in | Seven days of booked times, without names, and any time released today while attendance is tracked |
| `GET /api/mine` | Signed in | The caller's own bookings |
| `POST /api/book` | Approved student | Reserve a time |
| `POST /api/cancel` | Owner or staff | Cancel a booking |
| `GET /api/staff` | Staff | All records |
| `POST /api/collect` | Staff | Record key collection. Not offered on the staff page for now |
| `POST /api/attendance` | Staff | Correct a no-show, or undo the correction. Only works while attendance is tracked |

Errors are returned as `{ "error": "message" }` with a matching HTTP status.

## Data

| Table | Contents |
| --- | --- |
| `profiles` | Intra login, role and approval |
| `reservations` | Day, start, end, and when it was created, notified, collected or cancelled, and by whom. Also staff corrections of no-shows |
| `intra_sessions` | A hash of each session token and its expiry |
| `discord_reminders` | Encrypted Discord recipient, removed after delivery |

Times are minutes since midnight and days are `YYYY-MM-DD`, always in campus time. Morocco has used GMT all year since September 2026, so the app uses GMT directly instead of relying on each computer's time zone data (see `shared/time.js`). Demo mode uses separate `demo_` tables for reservations and reminders. The app does not collect email addresses: Intra sends one at sign-in and it is ignored. The `availability` and `staff_invites` tables, and the `email` and `returned_` columns, come from earlier versions and are unused.

Attendance tracking is written and tested but paused with `settings.trackAttendance` in `shared/rules.js`. When it is on, a booking whose key is not collected within 15 minutes is a no-show and the rest of its time reopens the same day. The staff page would then need a way to record collected keys again.

Locally, data is stored in `.data/`, which Git ignores.

## Security and privacy

- Overlaps are checked and saved in one database statement, so two simultaneous requests cannot both succeed.
- With 42 Intra, the role comes from Intra's staff flag and campus list, never from what the user selects.
- Sessions last 12 hours in cookies that page scripts cannot read. The database holds only a hash of the token.
- Student and staff sessions are separate: one does not open the other's page.
- Requests that change data must come from the site itself.
- The page may only run scripts served by the site, and text from users is escaped before display.
- Discord user IDs are stored only as a keyed hash or encrypted.
- The local server accepts connections from the same computer only and **must not be exposed to a network**, because it simulates the sign-in gate.

## Tests

```sh
npm test
```

The tests run the real server code against a temporary in-memory database. They cover booking rules, conflicts, access control, sign-in, key collection, Discord requests and the browser's logic. 42 Intra and Discord are simulated.

## Before a real deployment

1. Get Bocal's approval and answers to the questions in the [README](../README.md#questions-for-bocal).
2. Register a 42 Intra application and set the variables in `.env.example`, with `DEMO_MODE` unset.
3. Check the sign-in callback, and the staff and campus checks, with real test accounts.
4. Apply the migrations in `drizzle/` to the production database.
5. Make sure the host removes any `oai-authenticated-*` headers sent by browsers. The server trusts them as the host's own sign-in gate.
6. Serve the site over HTTPS, which installing it as an app also requires.
7. Set up backups, a retention period and an owner for the service.
