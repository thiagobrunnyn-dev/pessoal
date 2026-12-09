CREATE TABLE `integration_health_cycles` (
	`owner_id` text NOT NULL,
	`route` text NOT NULL,
	`last_attempt_at` text NOT NULL,
	`last_ok_at` text,
	`last_failure_at` text,
	`last_http_status` integer NOT NULL,
	PRIMARY KEY(`owner_id`, `route`),
	CONSTRAINT "ck_integration_health_route" CHECK("integration_health_cycles"."route" IN ('events','groups','requests','health','omie','laundry')),
	CONSTRAINT "ck_integration_health_http" CHECK("integration_health_cycles"."last_http_status" BETWEEN 100 AND 599)
);
