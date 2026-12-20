CREATE TABLE `utility_bills` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`utility` text NOT NULL,
	`provider` text NOT NULL,
	`provider_key` text NOT NULL,
	`installation` text NOT NULL,
	`installation_key` text NOT NULL,
	`competence` text NOT NULL,
	`due_on` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`property_id` text NOT NULL,
	`cost_center_id` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cost_center_id`) REFERENCES `cost_centers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "utility_bills_valid_type" CHECK("utility_bills"."utility" IN ('water','electricity')),
	CONSTRAINT "utility_bills_nonnegative_amount" CHECK("utility_bills"."amount_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_utility_bills_identity` ON `utility_bills` (`owner_id`,`utility`,`provider_key`,`installation_key`,`competence`);--> statement-breakpoint
CREATE INDEX `idx_utility_bills_recent` ON `utility_bills` (`owner_id`,`competence`,`due_on`,`id`);