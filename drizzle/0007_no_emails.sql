-- The app no longer asks for, receives or stores email addresses.
-- The empty profiles.email column and staff_invites table are unused.
UPDATE profiles SET email = '';
--> statement-breakpoint
DELETE FROM staff_invites;
