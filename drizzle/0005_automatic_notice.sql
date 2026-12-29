-- Existing active bookings become visible as notified at migration time.
-- Do not backdate notices or change completed / cancelled records.
UPDATE reservations
SET notified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE notified_at IS NULL AND cancelled_at IS NULL AND day >= date('now');
--> statement-breakpoint
UPDATE demo_reservations
SET notified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE notified_at IS NULL AND cancelled_at IS NULL AND day >= date('now');
