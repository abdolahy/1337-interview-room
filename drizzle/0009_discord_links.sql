-- Which 42 account a Discord account belongs to, and the one-time codes that prove it.
CREATE TABLE discord_links (
 discord_uid TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE REFERENCES profiles(uid), linked_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE discord_link_codes (
 code_hash TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE REFERENCES profiles(uid), expires_at INTEGER NOT NULL
);
