# 1337 Reservations

Interview room booking for the Working Space, opposite C4. This prototype replaces requests sent manually to Bocal with a shared reservation calendar.

## Run the review

Requires Node.js 22.13 or newer (Node.js 24 recommended). There are no npm dependencies and no credentials are needed.

```sh
npm start
```

Open [localhost:3000](http://localhost:3000). On Mac, you can also open `Start.command`.

- **Student:** select **Sign in as student**, drag across the calendar, and confirm a reservation.
- **Staff:** select **Sign in as staff** to see the reservation records. Record key collection from 30 minutes before an interview. The most recent collection identifies the last recorded key holder, not a guarantee of the key's current physical location.

The room is available every day. Same-day bookings and overlapping reservations are rejected by the server. Existing bookings appear in red without identifying the student. Bocal notice is recorded automatically when a booking is created. Staff can view the activity for each reservation and export the records.

The local review uses fictional accounts and a sample booking. The application stores local demo data in `.data/`. Stop the server before removing that folder to reset the demo.

## Project structure

| Path | Responsibility |
| --- | --- |
| `web/` | HTML, styles, and student and Bocal interfaces |
| `worker/index.js` | HTTP routes and access checks |
| `worker/auth.js` | 42 OAuth and isolated demo sessions |
| `worker/bookings.js` | Shared database access and atomic reservation creation |
| `worker/core.js` | Date validation, Casablanca time and HTTP helpers |
| `worker/discord.js` | Signed Discord interactions and reminder delivery |
| `drizzle/` | Ordered SQLite/D1 migrations |
| `scripts/` | Local review server, page build and automated tests |

Run the tests with:

```sh
npm test
```

The page is assembled from `web/` automatically before testing or starting. Generated output is ignored by Git.

## Deployment considerations

This is a review prototype, not an official campus deployment. The local server binds to loopback only and simulates the outer authentication gate. Never expose it to the network. Real OAuth and Discord access are disabled for local review.

For a production deployment, Bocal must approve the service and verify the 42 callback and staff authorization with actual test accounts. Use the verified 42 staff flag and campus membership, never a user-supplied role. Student identities remain restricted to staff records. Notification timestamps record when the booking was entered in those records; external delivery requires a configured and tested staff webhook. Physical key returns are not tracked.

The optional Discord integration is described in [discord-app/README.md](discord-app/README.md). It has no access to the student directory or Discord message history and is not connected to the real campus server. Credentials, runtime databases and production deployment metadata are not included.
