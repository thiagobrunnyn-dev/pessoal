CREATE TABLE `inspection_pdf_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`property_id` text NOT NULL,
	`state_code` text,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`property_revision` integer NOT NULL,
	`object_key` text NOT NULL,
	`sha256` text NOT NULL,
	`size` integer NOT NULL,
	`pages` integer NOT NULL,
	`technical_json` text NOT NULL,
	`association_note` text NOT NULL,
	`actor_user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_pdf_import_request` ON `inspection_pdf_imports` (`owner_id`,`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_pdf_import_hash_scope` ON `inspection_pdf_imports` (`owner_id`,`property_id`,`scope_version`,`sha256`);--> statement-breakpoint
CREATE INDEX `idx_pdf_import_property` ON `inspection_pdf_imports` (`owner_id`,`property_id`);