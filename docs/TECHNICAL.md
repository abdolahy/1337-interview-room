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
| `shared/rules.js` | Booking and cancellation rules |
| `worker/index.js` | Sends each request to the right part |
| `worker/api.js` | API routes and who may use them |
| `worker/bookings.js` | Database access, creating and cancelling bookings |
| `worker/rate-limit.js` | Slows down accounts that send too many requests |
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
| `GET /api/calendar?from=YYYY-MM-DD` | Signed in | Booked times in seven days, without names or bookings that have ended |
| `GET /api/mine` | Signed in | The caller's own upcoming bookings |
| `POST /api/book` | Approved student | Reserve a time |
| `POST /api/cancel` | Owner or staff | Cancel a booking |
| `GET /api/staff` | Staff | All bookings with logins, including cancelled ones |

Errors are returned as `{ "error": "message" }` with a matching HTTP status.

## Data

| Table | Contents |
| --- | --- |
| `profiles` | Intra login, role and approval |
| `reservations` | Day, start, end, who booked, when it was created, and when and by whom it was cancelled |
| `intra_sessions` | A hash of each session token and its expiry |
| `discord_reminders` | Encrypted Discord recipient, removed after delivery |

Times are minutes since midnight and days are `YYYY-MM-DD`, always in campus time. Morocco has used GMT all year since September 2026, so the app uses GMT directly instead of relying on each computer's time zone data (see `shared/time.js`). Demo mode uses separate `demo_` tables for reservations and reminders. The app does not collect email addresses: Intra sends one at sign-in and it is ignored.

Reminders go out 30 minutes before an interview. Discord bookings get a direct message, and the database records each one, so a restart does not send it twice. Site bookings get a browser notification, which works only while the site is open in a tab or as an app, because the app has no other way to reach the student.

Locally, data is stored in `.data/`, which Git ignores.

## Security and privacy

- Overlaps are checked and saved in one database statement, so two simultaneous requests cannot both succeed.
- With 42 Intra, the role comes from Intra's staff flag and campus list, never from what the user selects.
- Sessions last 12 hours in cookies that page scripts cannot read. The database holds only a hash of the token.
- Student and staff sessions are separate: one does not open the other's page.
- Requests that change data must come from the site itself.
- The page may only run scripts served by the site, and text from users is escaped before display. Other sites cannot show it in a frame.
- Every value reaches the database as a bound parameter, never as part of the SQL text.
- CSV cells that a spreadsheet could run as a formula are exported as plain text.
- Request bodies over 10 KB are refused. An account can send 300 requests a minute, or 10 on Discord. These counts are kept in memory by each server instance.
- The hosting platform's sign-in headers are ignored unless `TRUST_PLATFORM_SIGN_IN=1` is set, because a browser could forge them. The local server sets it and replaces the headers itself.
- Discord user IDs are stored only as a keyed hash or encrypted.
- The local server accepts connections from the same computer only and **must not be exposed to a network**, because it simulates the sign-in gate. [The hosted test version](HOSTING.md) puts a shared password in front of it.

## Tests

```sh
npm test
```

The tests run the real server code against a temporary in-memory database. They cover booking rules, conflicts, access control, sign-in, Discord requests and the browser's logic. `test/security.test.js` tries to break in: SQL and script injection, forged identities, oversized input and floods. 42 Intra and Discord are simulated.

## Before a real deployment

1. Get Bocal's approval.
2. Register a 42 Intra application and set the variables in `.env.example`, with `DEMO_MODE` unset.
3. Check the sign-in callback, and the staff and campus checks, with real test accounts.
4. Apply the migrations in `drizzle/` to the production database.
5. Leave `TRUST_PLATFORM_SIGN_IN` unset. Set it only if the host has its own sign-in gate and replaces any `oai-authenticated-*` headers sent by browsers.
6. Serve the site over HTTPS, which installing it as an app also requires.
7. Limit requests per address at the host, because the app's own limits only cover signed-in accounts.
8. Set up backups, a retention period and an owner for the service.
