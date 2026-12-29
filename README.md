# 1337 Reservations — staff review

A private prototype for the interview room in the Working Space, opposite C4. It includes an interactive weekly calendar, student reservations, and a separate Bocal portal for slot management and auditable key-handling records.

## Run on a Mac (or Linux)

Requirements: Git and Node.js 22.13 or newer (Node.js 24 recommended). No npm dependencies, API credentials, or cloud service are needed to run the local review.

From the extracted folder:

```sh
npm test
npm start
```

Open http://localhost:3000. The server binds only to the loopback interface and is intended for local review, not deployment.

- **Student:** click “Sign in as teststudent”. Drag through green availability to select a range and confirm.
- **Staff:** open http://localhost:3000/staff and click “Sign in as staff”. Review consolidated reservation records, including key handovers and per-booking activity, The room is always available for advance reservations, so staff do not open or close slots.

The first local startup adds a fictional sample reservation for the next day, so the calendar can be reviewed immediately. Green means available, red means someone else's booking, purple means your own reservation, and gray means unavailable. The × controls cancel your own future reservation or staff can cancel eligible bookings directly in records. Use the ! button for room rules and the My bookings tab for upcoming and historical reservations. All test information is stored in a local SQLite database under `.data/`; it is not committed. To reset the demo, stop the server and remove the local `.data/` folder.

## Rules and security

- Booking requires a date, start/end time, and acceptance of the room rules.
- Same-day bookings and overlapping reservations are rejected on the backend.
- Students see anonymous occupied time; staff can see the student's login and the complete booking/notice/key collection/return record.
- Notify Bocal the day before the interview. Staff record key collection from 30 minutes before and record return after the interview.
- The production-oriented Worker has independent test and live availability/reservation tables.
- The local adapter deliberately simulates the reviewer's outer authentication. **Do not deploy it publicly.**

## Project layout

- `worker/index.js` — server-side authorization, booking APIs, and responsive browser interface.
- `drizzle/` — ordered SQLite/D1 migrations.
- `scripts/local-server.mjs` — loopback-only local Node/SQLite review adapter.
- `scripts/test*.mjs` — automated tests of booking conflicts, role separation, demo isolation, and mocked OAuth.

## Production status

This is a prototype for review, not an official 1337 campus deployment. The 42 OAuth integration is present as code but deliberately disabled in this local demo. Live OAuth must be verified end-to-end, including the registered callback, real student eligibility and token rotation, before campus rollout. The local demo has no real student accounts, deployment credentials, host project IDs, or real reservation records. Production sign-in automatically recognizes staff through the verified 42 staff flag and 1337 campus membership; no manual invitations are needed. Institutional approval and live role checks are still required before rollout.

### Discord alternative (review only)
See [discord-app/README.md](discord-app/README.md) for the optional signed interaction endpoint, guild command registration and encrypted DM reminder job. It shares the same availability and bookings; it does not read Discord messages, the Intra directory, or other students' records. Disabled by default, and no real Discord app has been installed. Testing uses synthetic events.

Students and staff can sign out via the account menu in the header. Students have light/dark mode and an Other useful links dialog with Attendo, Supervisor and Tobis. Theme preferences are stored locally in the browser. Links open in a new tab.
