CREATE TABLE `lodging_environment_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`property_id` text NOT NULL,
	`scope_version` integer NOT NULL,
	`state_code` text,
	`worksite_id` text,
	`environment` text NOT NULL,
	`environment_key` text NOT NULL,
	`object_key` text NOT NULL,
	`content_type` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`created_at` text NOT NULL,
	`uploaded_by` text NOT NULL,
	`request_id` text NOT NULL,
	`request_fingerprint` text NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_lodging_environment_photos_size" CHECK("lodging_environment_photos"."size" BETWEEN 1 AND 4194304),
	CONSTRAINT "ck_lodging_environment_photos_type" CHECK("lodging_environment_photos"."content_type" IN ('image/jpeg','image/png','image/webp')),
	CONSTRAINT "ck_lodging_environment_photos_environment" CHECK(length("lodging_environment_photos"."environment") BETWEEN 1 AND 100 AND length("lodging_environment_photos"."environment_key") > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lodging_environment_photos_object_key_unique` ON `lodging_environment_photos` (`object_key`);--> statement-breakpoint
CREATE INDEX `idx_lodging_environment_photos_property` ON `lodging_environment_photos` (`owner_id`,`property_id`,`scope_version`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_environment_photos_request` ON `lodging_environment_photos` (`owner_id`,`request_id`);