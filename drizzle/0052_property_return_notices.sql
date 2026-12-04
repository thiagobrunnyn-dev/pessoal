CREATE TABLE `property_return_notices` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`property_id` text NOT NULL,
	`state_code` text,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`planned_on` text NOT NULL,
	`responsible` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`received_by` text,
	`received_on` text,
	`received_time` text,
	`receipt_key` text,
	`receipt_type` text,
	`receipt_size` integer,
	`receipt_hash` text,
	`recorded_by` text,
	`recorded_at` text,
	`record_request` text,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_property_return_evidence" CHECK(("property_return_notices"."recorded_at" IS NULL AND "property_return_notices"."receipt_key" IS NULL) OR ("property_return_notices"."recorded_at" IS NOT NULL AND "property_return_notices"."receipt_key" IS NOT NULL AND "property_return_notices"."received_by" IS NOT NULL AND "property_return_notices"."received_on" IS NOT NULL AND "property_return_notices"."received_time" IS NOT NULL AND "property_return_notices"."receipt_hash" IS NOT NULL AND "property_return_notices"."receipt_type" IS NOT NULL AND "property_return_notices"."receipt_size" > 0 AND "property_return_notices"."recorded_by" IS NOT NULL AND "property_return_notices"."record_request" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `property_return_notices_receipt_key_unique` ON `property_return_notices` (`receipt_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `property_return_notices_record_request_unique` ON `property_return_notices` (`record_request`);--> statement-breakpoint
CREATE INDEX `idx_property_return_history` ON `property_return_notices` (`owner_id`,`property_id`,`scope_version`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_property_return_open` ON `property_return_notices` (`owner_id`,`property_id`,`scope_version`) WHERE "property_return_notices"."recorded_at" IS NULL;