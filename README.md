# 1337 Reservations

Booking for the interview room in the Working Space, opposite C4. Students reserve the room on a shared calendar instead of writing to Bocal, and Bocal gets one place to see who booked and when.

This is a **review prototype**, not an official campus service. It runs on your own computer with fictional accounts and sample bookings.

## Install and run

You need [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 22.13 or newer. Check your version with `node --version`.

1. Clone the repository. It is private, so your GitHub account must have been given access.

   ```sh
   git clone https://github.com/abdolahy/1337-interview-room.git
   cd 1337-interview-room
   ```

   With an SSH key on GitHub, use `git@github.com:abdolahy/1337-interview-room.git` instead.

2. Start the app. There are no packages to install and no credentials to set, so you can skip `npm install`.

   ```sh
   npm start
   ```

3. Open [localhost:3000](http://localhost:3000). Press `Ctrl+C` in the terminal to stop the app.

On a Mac you can double-click `Start.command` instead of steps 2 and 3.

| Command | What it does |
| --- | --- |
| `npm start` | Builds and starts the app |
| `PORT=3001 npm start` | Uses another port if 3000 is taken (macOS and Linux) |
| `npm test` | Runs the automated tests |
| `npm run intra:setup` | Sets up optional [42 sign-in](docs/TECHNICAL.md#42-sign-in) |
| `npm run discord:setup` | Sets up the optional [Discord bot](discord-app/README.md) |
| `npm run reset` | Deletes the local review data. Stop the app first |

To get later changes, run `git pull` and start the app again.

## Try it

### As a student

1. Choose **Sign in as student**.
2. Drag across free time on the calendar, or choose **Reserve the room**.
3. Accept the room rules and confirm. Your booking appears on the calendar and in **My bookings**, where you can cancel it.

When the optional [Discord bot](discord-app/README.md) is running, **Add to Discord** next to **Reserve the room** adds it to your Discord account.

### As Bocal staff

1. Sign out, then choose **Sign in as staff**.
2. The calendar shows every booking with the login of who reserved it. Use the arrows to see past weeks.
3. Type a login in **Search for a student** to see only that student's reservations. The calendar moves to the nearest one, and the others are listed above it.
4. Choose **Records** in the menu for a list of all bookings, including cancelled ones. Search or filter it, or choose **Export CSV** to download it.

### With real 42 accounts

By default the app uses test accounts. To let only 1337 students and staff sign in, follow [42 sign-in](docs/TECHNICAL.md#42-sign-in).

### Install it as an app

In Chrome or Edge, choose **Install app** in the menu. In Safari on a Mac, use **File > Add to Dock**. The site then opens in its own window from its own icon. Installing on a phone needs the site to be hosted online with HTTPS, so it does not work from `localhost` on another device.

### Start again

To start again with fresh sample data, stop the server and run `npm run reset`.

## Room rules in the app

- Bookings are made at least one calendar day ahead, in 15-minute steps, at any time of day.
- Two bookings can never overlap. The first one confirmed gets the room.
- Students see that a time is taken, but not by whom. Only staff see names.
- The app never asks for an email or other personal details. It stores the Intra login and the booking.
- Each booking appears on the staff page straight away, so Bocal needs no separate message.
- Bookings open one year ahead. A student can hold 20 upcoming bookings, and make 30 in an hour, which only stops abuse.
- A booking can be cancelled until it starts.
- The student gets a reminder 30 minutes before. For bookings made on the site, the site must be open and notifications allowed.

## Documentation

- [Technical guide](docs/TECHNICAL.md): technologies, structure, data, security, tests and deployment
- [Discord integration](discord-app/README.md): how to book from Discord and set up the bot
