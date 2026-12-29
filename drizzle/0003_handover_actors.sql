ALTER TABLE reservations ADD COLUMN collected_by TEXT;
--> statement-breakpoint
ALTER TABLE reservations ADD COLUMN returned_by TEXT;
--> statement-breakpoint
ALTER TABLE demo_reservations ADD COLUMN collected_by TEXT;
--> statement-breakpoint
ALTER TABLE demo_reservations ADD COLUMN returned_by TEXT;
