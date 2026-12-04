CREATE TABLE `ksi_visit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`state_code` text,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`revision` integer NOT NULL,
	`values_json` text NOT NULL,
	`actor_user_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_ksi_visit_events_property` ON `ksi_visit_events` (`property_id`,`revision`);--> statement-breakpoint
CREATE TABLE `ksi_visits` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`state_code` text,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`revision` integer NOT NULL,
	`values_json` text NOT NULL,
	`last_event_id` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_ksi_visits_owner` ON `ksi_visits` (`owner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_ksi_visits_scope` ON `ksi_visits` (`owner_id`,`property_id`,`scope_version`);