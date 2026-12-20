ALTER TABLE `person_profiles` ADD `guest_whatsapp` text;--> statement-breakpoint
ALTER TABLE `person_profiles` ADD `guest_whatsapp_verified` integer DEFAULT 0 NOT NULL;