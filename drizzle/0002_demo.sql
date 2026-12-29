CREATE TABLE demo_availability (day TEXT NOT NULL, minute INTEGER NOT NULL, PRIMARY KEY(day,minute));
--> statement-breakpoint
CREATE TABLE demo_reservations (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES profiles(uid), day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, created_at TEXT NOT NULL, notified_at TEXT, collected_at TEXT, returned_at TEXT, cancelled_at TEXT, cancelled_by TEXT);
--> statement-breakpoint
CREATE INDEX demo_reservations_day ON demo_reservations(day,start,end);
