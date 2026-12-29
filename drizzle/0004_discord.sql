CREATE TABLE discord_reminders (
 booking_id TEXT PRIMARY KEY, recipient TEXT NOT NULL, day TEXT NOT NULL, start INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE demo_discord_reminders (
 booking_id TEXT PRIMARY KEY, recipient TEXT NOT NULL, day TEXT NOT NULL, start INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL DEFAULT 0
);
