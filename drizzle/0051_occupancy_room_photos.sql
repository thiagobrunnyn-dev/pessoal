CREATE TABLE `occupancy_room_photos` (
	`room_id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`state_code` text,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`asset_id` text NOT NULL,
	`object_key` text NOT NULL,
	`content_type` text NOT NULL,
	`updated_at` text NOT NULL,
	`actor_user_id` text NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `occupancy_rooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "occupancy_room_photo_mime" CHECK("occupancy_room_photos"."content_type" IN ('image/jpeg','image/png','image/webp'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `occupancy_room_photos_asset_id_unique` ON `occupancy_room_photos` (`asset_id`);