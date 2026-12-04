CREATE TABLE `n8n_health_events` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`workflow_id` text NOT NULL,
	`execution_id` text,
	`event_type` text NOT NULL,
	`occurred_at` text NOT NULL,
	`received_at` text NOT NULL,
	CONSTRAINT "ck_n8n_health_type" CHECK("n8n_health_events"."event_type" IN ('workflow_failed','trigger_failed'))
);
--> statement-breakpoint
CREATE INDEX `idx_n8n_health_owner_received` ON `n8n_health_events` (`owner_id`,`received_at`);