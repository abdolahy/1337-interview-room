-- No-shows are worked out from the times on a booking, not stored.
-- These columns hold a staff correction: 'attended' or 'excused'.
ALTER TABLE reservations ADD COLUMN attendance TEXT;
--> statement-breakpoint
ALTER TABLE reservations ADD COLUMN attendance_by TEXT;
--> statement-breakpoint
ALTER TABLE reservations ADD COLUMN attendance_at TEXT;
--> statement-breakpoint
ALTER TABLE demo_reservations ADD COLUMN attendance TEXT;
--> statement-breakpoint
ALTER TABLE demo_reservations ADD COLUMN attendance_by TEXT;
--> statement-breakpoint
ALTER TABLE demo_reservations ADD COLUMN attendance_at TEXT;
