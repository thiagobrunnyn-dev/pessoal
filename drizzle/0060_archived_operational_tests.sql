CREATE TABLE `archived_operational_tests` (
	`owner_id` text NOT NULL,
	`item_type` text NOT NULL,
	`item_id` text NOT NULL,
	`revision` integer NOT NULL,
	`deleted_at` text NOT NULL,
	`deleted_by` text NOT NULL,
	PRIMARY KEY(`owner_id`, `item_type`, `item_id`),
	CONSTRAINT "ck_archived_test_source" CHECK("archived_operational_tests"."item_type" IN ('maintenance','request_intake'))
);
