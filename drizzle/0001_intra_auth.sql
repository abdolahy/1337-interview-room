ALTER TABLE profiles ADD COLUMN intra_login TEXT;
--> statement-breakpoint
CREATE TABLE intra_sessions (token_hash TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES profiles(uid), expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX intra_sessions_expires ON intra_sessions(expires_at);
