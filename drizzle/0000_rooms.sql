CREATE TABLE profiles (uid TEXT PRIMARY KEY, email TEXT NOT NULL, login TEXT NOT NULL UNIQUE, role TEXT NOT NULL DEFAULT 'student', approved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE staff_invites (email TEXT PRIMARY KEY, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE availability (day TEXT NOT NULL, minute INTEGER NOT NULL, PRIMARY KEY(day,minute));
--> statement-breakpoint
CREATE TABLE reservations (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES profiles(uid), day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, created_at TEXT NOT NULL, notified_at TEXT, collected_at TEXT, returned_at TEXT, cancelled_at TEXT, cancelled_by TEXT);
--> statement-breakpoint
CREATE INDEX reservations_day ON reservations(day,start,end);
