-- Fields and tables left over from removed features: emails, staff invitations,
-- opening hours, key collection and attendance. A booking's notice time was always
-- the time it was created.
DROP TABLE staff_invites;
--> statement-breakpoint
DROP TABLE availability;
--> statement-breakpoint
DROP TABLE demo_availability;
--> statement-breakpoint
ALTER TABLE profiles DROP COLUMN email;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN notified_at;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN collected_at;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN collected_by;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN returned_at;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN returned_by;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN attendance;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN attendance_by;
--> statement-breakpoint
ALTER TABLE reservations DROP COLUMN attendance_at;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN notified_at;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN collected_at;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN collected_by;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN returned_at;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN returned_by;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN attendance;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN attendance_by;
--> statement-breakpoint
ALTER TABLE demo_reservations DROP COLUMN attendance_at;
--> statement-breakpoint
CREATE INDEX reservations_uid ON reservations(uid, created_at);
--> statement-breakpoint
CREATE INDEX demo_reservations_uid ON demo_reservations(uid, created_at);
