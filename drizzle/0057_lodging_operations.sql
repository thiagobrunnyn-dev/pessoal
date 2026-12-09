CREATE TABLE `lodging_client_grants` (
	`owner_id` text NOT NULL,
	`worksite_id` text NOT NULL,
	`user_id` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by` text NOT NULL,
	`revoked_at` text,
	PRIMARY KEY(`owner_id`, `worksite_id`, `user_id`),
	FOREIGN KEY (`worksite_id`) REFERENCES `cost_centers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `app_members`(`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `lodging_incident_events` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`incident_id` text NOT NULL,
	`action` text NOT NULL,
	`revision` integer NOT NULL,
	`request_id` text NOT NULL,
	`request_fingerprint` text NOT NULL,
	`actor_user_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `lodging_incidents`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_lodging_incident_events_action" CHECK("lodging_incident_events"."action" IN ('create','review','client_accept'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_incident_events_request` ON `lodging_incident_events` (`owner_id`,`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_incident_events_revision` ON `lodging_incident_events` (`incident_id`,`revision`);--> statement-breakpoint
CREATE TABLE `lodging_incidents` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`property_id` text NOT NULL,
	`room_id` text NOT NULL,
	`state_code` text,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`slot_numbers` text,
	`reason` text NOT NULL,
	`responsible` text NOT NULL,
	`due_on` text NOT NULL,
	`work_order_id` text NOT NULL,
	`rule_id` text,
	`ruleset_id` text,
	`rule_version` integer,
	`impedes` integer NOT NULL,
	`needs_client_acceptance` integer NOT NULL,
	`before_photo_id` text,
	`after_photo_id` text,
	`test_result` text,
	`reviewed_at` text,
	`reviewed_by` text,
	`reviewed_by_name` text,
	`client_evidence_allowed` integer DEFAULT 0 NOT NULL,
	`client_accepted_at` text,
	`client_accepted_by` text,
	`client_accepted_by_name` text,
	`revision` integer NOT NULL,
	`last_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`room_id`) REFERENCES `occupancy_rooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`before_photo_id`) REFERENCES `work_order_photos`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`after_photo_id`) REFERENCES `work_order_photos`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_lodging_incidents_impedes" CHECK("lodging_incidents"."impedes" IN (0,1) AND ("lodging_incidents"."impedes"=0 OR "lodging_incidents"."rule_id" IS NOT NULL)),
	CONSTRAINT "ck_lodging_incidents_rule" CHECK(("lodging_incidents"."rule_id" IS NULL AND "lodging_incidents"."ruleset_id" IS NULL AND "lodging_incidents"."rule_version" IS NULL) OR ("lodging_incidents"."ruleset_id" IS NOT NULL AND "lodging_incidents"."rule_version" IS NOT NULL AND "lodging_incidents"."rule_version">0)),
	CONSTRAINT "ck_lodging_incidents_acceptance" CHECK("lodging_incidents"."needs_client_acceptance" IN (0,1) AND ("lodging_incidents"."client_accepted_at" IS NULL OR ("lodging_incidents"."needs_client_acceptance"=1 AND "lodging_incidents"."reviewed_at" IS NOT NULL AND "lodging_incidents"."client_accepted_by" IS NOT NULL))),
	CONSTRAINT "ck_lodging_incidents_review" CHECK("lodging_incidents"."reviewed_at" IS NULL OR ("lodging_incidents"."reviewed_by" IS NOT NULL AND "lodging_incidents"."before_photo_id" IS NOT NULL AND "lodging_incidents"."after_photo_id" IS NOT NULL AND "lodging_incidents"."before_photo_id"<>"lodging_incidents"."after_photo_id" AND "lodging_incidents"."test_result" IS NOT NULL)),
	CONSTRAINT "ck_lodging_incidents_client_evidence" CHECK("lodging_incidents"."client_evidence_allowed" IN (0,1) AND ("lodging_incidents"."client_evidence_allowed"=0 OR "lodging_incidents"."reviewed_at" IS NOT NULL)),
	CONSTRAINT "ck_lodging_incidents_slots" CHECK("lodging_incidents"."slot_numbers" IS NULL OR (json_valid("lodging_incidents"."slot_numbers") AND json_type("lodging_incidents"."slot_numbers")='array' AND json_array_length("lodging_incidents"."slot_numbers")>0))
);
--> statement-breakpoint
CREATE INDEX `idx_lodging_incidents_property` ON `lodging_incidents` (`owner_id`,`property_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_lodging_incidents_active` ON `lodging_incidents` (`owner_id`,`property_id`,`room_id`,`scope_version`) WHERE "lodging_incidents"."impedes"=1 AND "lodging_incidents"."reviewed_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_incidents_order` ON `lodging_incidents` (`work_order_id`);--> statement-breakpoint
CREATE TABLE `lodging_inventory_rule_pins` (
	`owner_id` text NOT NULL,
	`worksite_id` text NOT NULL,
	`category` text NOT NULL,
	`ruleset_id` text NOT NULL,
	`revision` integer NOT NULL,
	`requires_client_acceptance` integer DEFAULT 0 NOT NULL,
	`updated_by` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `worksite_id`, `category`),
	FOREIGN KEY (`ruleset_id`) REFERENCES `lodging_inventory_rulesets`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_lodging_inventory_pin_revision" CHECK("lodging_inventory_rule_pins"."revision">0),
	CONSTRAINT "ck_lodging_inventory_pin_acceptance" CHECK("lodging_inventory_rule_pins"."requires_client_acceptance" IN (0,1)),
	CONSTRAINT "ck_lodging_inventory_pin_category" CHECK("lodging_inventory_rule_pins"."category" IN ('operational','technical','foreman','staff','engineering_coordination','supervisors'))
);
--> statement-breakpoint
CREATE TABLE `lodging_inventory_rulesets` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`worksite_id` text NOT NULL,
	`category` text NOT NULL,
	`version` integer NOT NULL,
	`rules_json` text NOT NULL,
	`request_id` text NOT NULL,
	`request_fingerprint` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "ck_lodging_inventory_rule_version" CHECK("lodging_inventory_rulesets"."version">0),
	CONSTRAINT "ck_lodging_inventory_rule_json" CHECK(json_valid("lodging_inventory_rulesets"."rules_json") AND json_type("lodging_inventory_rulesets"."rules_json")='array' AND json_array_length("lodging_inventory_rulesets"."rules_json") BETWEEN 1 AND 100),
	CONSTRAINT "ck_lodging_inventory_rule_category" CHECK("lodging_inventory_rulesets"."category" IN ('operational','technical','foreman','staff','engineering_coordination','supervisors'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_inventory_rule_version` ON `lodging_inventory_rulesets` (`owner_id`,`worksite_id`,`category`,`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_inventory_rule_request` ON `lodging_inventory_rulesets` (`owner_id`,`request_id`);--> statement-breakpoint
CREATE TABLE `lodging_reservation_events` (
	`id` text PRIMARY KEY NOT NULL,
	`reservation_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`property_id` text NOT NULL,
	`room_id` text NOT NULL,
	`state_code` text NOT NULL,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`action` text NOT NULL,
	`revision` integer NOT NULL,
	`before_snapshot` text NOT NULL,
	`after_snapshot` text NOT NULL,
	`reason` text NOT NULL,
	`actor_user_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`request_id` text NOT NULL,
	`request_fingerprint` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`reservation_id`) REFERENCES `lodging_reservations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`room_id`) REFERENCES `occupancy_rooms`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "lodging_reservation_event_action" CHECK("lodging_reservation_events"."action" IN ('reserve','transfer','check_in','check_out','cancel','confirm_orientation','update_reception'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_reservation_event_request` ON `lodging_reservation_events` (`owner_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `idx_lodging_reservation_event_history` ON `lodging_reservation_events` (`owner_id`,`reservation_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `lodging_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`person_profile_id` text NOT NULL,
	`property_id` text NOT NULL,
	`room_id` text NOT NULL,
	`slot_number` integer NOT NULL,
	`state_code` text NOT NULL,
	`worksite_id` text,
	`scope_version` integer NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`reception_json` text,
	`property_json` text NOT NULL,
	`person_json` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'reserved' NOT NULL,
	`stay_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`allocation_version` integer DEFAULT 1 NOT NULL,
	`orientation_confirmed_version` integer,
	`orientation_confirmed_at` text,
	`last_action` text NOT NULL,
	`last_reason` text DEFAULT '' NOT NULL,
	`last_event_id` text NOT NULL,
	`request_id` text NOT NULL,
	`request_fingerprint` text NOT NULL,
	`actor_user_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`person_profile_id`) REFERENCES `person_profiles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`room_id`) REFERENCES `occupancy_rooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stay_id`) REFERENCES `occupancy_stays`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "lodging_reservation_status" CHECK("lodging_reservations"."status" IN ('reserved','checked_in','checked_out','cancelled')),
	CONSTRAINT "lodging_reservation_slot" CHECK(typeof("lodging_reservations"."slot_number")='integer' AND "lodging_reservations"."slot_number" BETWEEN 1 AND 200),
	CONSTRAINT "lodging_reservation_interval" CHECK("lodging_reservations"."starts_on"<"lodging_reservations"."ends_on" AND length("lodging_reservations"."starts_on")=10 AND length("lodging_reservations"."ends_on")=10 AND date("lodging_reservations"."starts_on",'+0 days') IS "lodging_reservations"."starts_on" AND date("lodging_reservations"."ends_on",'+0 days') IS "lodging_reservations"."ends_on"),
	CONSTRAINT "lodging_reservation_json" CHECK(json_valid("lodging_reservations"."property_json") AND json_valid("lodging_reservations"."person_json") AND ("lodging_reservations"."reception_json" IS NULL OR json_valid("lodging_reservations"."reception_json")))
);
--> statement-breakpoint
CREATE INDEX `idx_lodging_reservation_property` ON `lodging_reservations` (`owner_id`,`property_id`,`status`,`starts_on`);--> statement-breakpoint
CREATE INDEX `idx_lodging_reservation_slot_interval` ON `lodging_reservations` (`owner_id`,`room_id`,`slot_number`,`starts_on`,`ends_on`);--> statement-breakpoint
CREATE INDEX `idx_lodging_reservation_person_interval` ON `lodging_reservations` (`owner_id`,`person_profile_id`,`starts_on`,`ends_on`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lodging_reservation_stay` ON `lodging_reservations` (`owner_id`,`stay_id`) WHERE "lodging_reservations"."stay_id" IS NOT NULL;
--> statement-breakpoint
-- Additive lodging reservation guards. No runtime data or seed records.
CREATE TRIGGER lodging_reservations_no_delete BEFORE DELETE ON lodging_reservations BEGIN SELECT RAISE(ABORT,'lodging_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservations_identity BEFORE UPDATE OF id,owner_id,person_profile_id,created_at ON lodging_reservations BEGIN SELECT RAISE(ABORT,'lodging_identity_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_events_no_delete BEFORE DELETE ON lodging_reservation_events BEGIN SELECT RAISE(ABORT,'lodging_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_events_no_update BEFORE UPDATE ON lodging_reservation_events BEGIN SELECT RAISE(ABORT,'lodging_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_valid_insert BEFORE INSERT ON lodging_reservations WHEN COALESCE((typeof(NEW.revision)='integer' AND NEW.revision>=1 AND typeof(NEW.allocation_version)='integer' AND NEW.allocation_version>=1 AND typeof(NEW.scope_version)='integer' AND NEW.scope_version>=0 AND length(NEW.notes)<=1000 AND length(NEW.last_reason)<=1000 AND NEW.starts_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND NEW.ends_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND NEW.status='reserved' AND NEW.last_action='reserve' AND NEW.revision=1 AND NEW.allocation_version=1 AND NEW.stay_id IS NULL AND NEW.orientation_confirmed_version IS NULL AND NEW.orientation_confirmed_at IS NULL AND EXISTS(SELECT 1 FROM properties p JOIN occupancy_rooms r ON r.property_id=p.id AND r.owner_id=p.owner_id WHERE p.id=NEW.property_id AND p.owner_id=NEW.owner_id AND p.archived_at IS NULL AND p.state_code IS NEW.state_code AND p.worksite_id IS NEW.worksite_id AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=NEW.scope_version AND r.id=NEW.room_id AND r.scope_version=NEW.scope_version AND r.state_code IS NEW.state_code AND r.worksite_id IS NEW.worksite_id AND r.capacity_confirmed=1 AND typeof(r.capacity)='integer' AND NEW.slot_number<=r.capacity) AND EXISTS(SELECT 1 FROM person_profiles p WHERE p.id=NEW.person_profile_id AND p.owner_id=NEW.owner_id AND p.directory='guest' AND p.status='active' AND p.state_code IS NEW.state_code) AND (NEW.reception_json IS NULL OR json_extract(NEW.reception_json,'$.profile_id') IS NULL OR EXISTS(SELECT 1 FROM person_profiles p WHERE p.id=json_extract(NEW.reception_json,'$.profile_id') AND p.owner_id=NEW.owner_id AND p.directory<>'guest' AND p.status='active' AND p.state_code IS NEW.state_code AND p.display_name=json_extract(NEW.reception_json,'$.name') AND p.job_title=json_extract(NEW.reception_json,'$.role')))),0)=0 BEGIN SELECT RAISE(ABORT,'lodging_reservation_invalid'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_valid_update BEFORE UPDATE ON lodging_reservations WHEN COALESCE((typeof(NEW.revision)='integer' AND NEW.revision>=1 AND typeof(NEW.allocation_version)='integer' AND NEW.allocation_version>=1 AND typeof(NEW.scope_version)='integer' AND NEW.scope_version>=0 AND length(NEW.notes)<=1000 AND length(NEW.last_reason)<=1000 AND NEW.starts_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND NEW.ends_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND NEW.revision=OLD.revision+1 AND NEW.last_event_id<>OLD.last_event_id AND NEW.request_id<>OLD.request_id AND (
 (NEW.last_action='transfer' AND OLD.status IN('reserved','checked_out') AND NEW.status='reserved' AND NEW.stay_id IS NULL AND NEW.allocation_version=OLD.allocation_version+1 AND NEW.orientation_confirmed_version IS NULL AND NEW.orientation_confirmed_at IS NULL AND EXISTS(SELECT 1 FROM properties p JOIN occupancy_rooms r ON r.property_id=p.id AND r.owner_id=p.owner_id WHERE p.id=NEW.property_id AND p.owner_id=NEW.owner_id AND p.archived_at IS NULL AND p.state_code IS NEW.state_code AND p.worksite_id IS NEW.worksite_id AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=NEW.scope_version AND r.id=NEW.room_id AND r.scope_version=NEW.scope_version AND r.state_code IS NEW.state_code AND r.worksite_id IS NEW.worksite_id AND r.capacity_confirmed=1 AND typeof(r.capacity)='integer' AND NEW.slot_number<=r.capacity) AND EXISTS(SELECT 1 FROM person_profiles p WHERE p.id=NEW.person_profile_id AND p.owner_id=NEW.owner_id AND p.directory='guest' AND p.status='active' AND p.state_code IS NEW.state_code) AND (NEW.reception_json IS NULL OR json_extract(NEW.reception_json,'$.profile_id') IS NULL OR EXISTS(SELECT 1 FROM person_profiles p WHERE p.id=json_extract(NEW.reception_json,'$.profile_id') AND p.owner_id=NEW.owner_id AND p.directory<>'guest' AND p.status='active' AND p.state_code IS NEW.state_code AND p.display_name=json_extract(NEW.reception_json,'$.name') AND p.job_title=json_extract(NEW.reception_json,'$.role')))) OR
 (NEW.last_action='cancel' AND OLD.status='reserved' AND NEW.status='cancelled' AND NEW.stay_id IS NULL AND NEW.property_id IS OLD.property_id AND NEW.room_id IS OLD.room_id AND NEW.slot_number IS OLD.slot_number AND NEW.state_code IS OLD.state_code AND NEW.worksite_id IS OLD.worksite_id AND NEW.scope_version IS OLD.scope_version AND NEW.starts_on IS OLD.starts_on AND NEW.ends_on IS OLD.ends_on AND NEW.reception_json IS OLD.reception_json AND NEW.property_json IS OLD.property_json AND NEW.person_json IS OLD.person_json AND NEW.notes IS OLD.notes AND NEW.allocation_version=OLD.allocation_version AND NEW.orientation_confirmed_version IS OLD.orientation_confirmed_version AND NEW.orientation_confirmed_at IS OLD.orientation_confirmed_at) OR
 (NEW.last_action='check_in' AND OLD.status='reserved' AND NEW.status='checked_in' AND NEW.stay_id IS NOT NULL AND NEW.property_id IS OLD.property_id AND NEW.room_id IS OLD.room_id AND NEW.slot_number IS OLD.slot_number AND NEW.state_code IS OLD.state_code AND NEW.worksite_id IS OLD.worksite_id AND NEW.scope_version IS OLD.scope_version AND NEW.starts_on IS OLD.starts_on AND NEW.ends_on IS OLD.ends_on AND NEW.reception_json IS OLD.reception_json AND NEW.property_json IS OLD.property_json AND NEW.person_json IS OLD.person_json AND NEW.notes IS OLD.notes AND NEW.allocation_version=OLD.allocation_version AND NEW.orientation_confirmed_version IS OLD.orientation_confirmed_version AND NEW.orientation_confirmed_at IS OLD.orientation_confirmed_at AND EXISTS(SELECT 1 FROM occupancy_stays s WHERE s.id=NEW.stay_id AND s.owner_id=NEW.owner_id AND s.room_id=NEW.room_id AND s.slot_number=NEW.slot_number AND s.person_profile_id=NEW.person_profile_id AND s.exit_on IS NULL AND s.entry_on>=NEW.starts_on AND s.entry_on<NEW.ends_on)) OR
 (NEW.last_action='check_out' AND OLD.status='checked_in' AND NEW.status='checked_out' AND NEW.stay_id IS OLD.stay_id AND NEW.property_id IS OLD.property_id AND NEW.room_id IS OLD.room_id AND NEW.slot_number IS OLD.slot_number AND NEW.state_code IS OLD.state_code AND NEW.worksite_id IS OLD.worksite_id AND NEW.scope_version IS OLD.scope_version AND NEW.starts_on IS OLD.starts_on AND NEW.ends_on IS OLD.ends_on AND NEW.reception_json IS OLD.reception_json AND NEW.property_json IS OLD.property_json AND NEW.person_json IS OLD.person_json AND NEW.notes IS OLD.notes AND NEW.allocation_version=OLD.allocation_version AND NEW.orientation_confirmed_version IS OLD.orientation_confirmed_version AND NEW.orientation_confirmed_at IS OLD.orientation_confirmed_at AND EXISTS(SELECT 1 FROM occupancy_stays s WHERE s.id=NEW.stay_id AND s.owner_id=NEW.owner_id AND s.exit_on IS NOT NULL)) OR
 (NEW.last_action='update_reception' AND OLD.status IN('reserved','checked_in') AND NEW.status=OLD.status AND NEW.stay_id IS OLD.stay_id AND NEW.property_id IS OLD.property_id AND NEW.room_id IS OLD.room_id AND NEW.slot_number IS OLD.slot_number AND NEW.state_code IS OLD.state_code AND NEW.worksite_id IS OLD.worksite_id AND NEW.scope_version IS OLD.scope_version AND NEW.starts_on IS OLD.starts_on AND NEW.ends_on IS OLD.ends_on AND NEW.property_json IS OLD.property_json AND NEW.person_json IS OLD.person_json AND NEW.notes IS OLD.notes AND NEW.allocation_version=OLD.allocation_version+1 AND NEW.orientation_confirmed_version IS NULL AND NEW.orientation_confirmed_at IS NULL AND (NEW.reception_json IS NULL OR json_extract(NEW.reception_json,'$.profile_id') IS NULL OR EXISTS(SELECT 1 FROM person_profiles p WHERE p.id=json_extract(NEW.reception_json,'$.profile_id') AND p.owner_id=NEW.owner_id AND p.directory<>'guest' AND p.status='active' AND p.state_code IS NEW.state_code AND p.display_name=json_extract(NEW.reception_json,'$.name') AND p.job_title=json_extract(NEW.reception_json,'$.role')))) OR
 (NEW.last_action='confirm_orientation' AND OLD.status IN('reserved','checked_in') AND NEW.status=OLD.status AND NEW.stay_id IS OLD.stay_id AND NEW.property_id IS OLD.property_id AND NEW.room_id IS OLD.room_id AND NEW.slot_number IS OLD.slot_number AND NEW.state_code IS OLD.state_code AND NEW.worksite_id IS OLD.worksite_id AND NEW.scope_version IS OLD.scope_version AND NEW.starts_on IS OLD.starts_on AND NEW.ends_on IS OLD.ends_on AND NEW.reception_json IS OLD.reception_json AND NEW.property_json IS OLD.property_json AND NEW.person_json IS OLD.person_json AND NEW.notes IS OLD.notes AND NEW.allocation_version=OLD.allocation_version AND NEW.orientation_confirmed_version=NEW.allocation_version AND NEW.orientation_confirmed_at IS NOT NULL AND (NEW.reception_json IS NULL OR json_extract(NEW.reception_json,'$.profile_id') IS NULL OR EXISTS(SELECT 1 FROM person_profiles p WHERE p.id=json_extract(NEW.reception_json,'$.profile_id') AND p.owner_id=NEW.owner_id AND p.directory<>'guest' AND p.status='active' AND p.state_code IS NEW.state_code AND p.display_name=json_extract(NEW.reception_json,'$.name') AND p.job_title=json_extract(NEW.reception_json,'$.role'))) AND NOT EXISTS(SELECT 1 FROM lodging_incidents i WHERE i.owner_id=NEW.owner_id AND i.property_id=NEW.property_id AND i.room_id=NEW.room_id AND i.scope_version=NEW.scope_version AND i.impedes=1 AND i.reviewed_at IS NULL AND (i.slot_numbers IS NULL OR EXISTS(SELECT 1 FROM json_each(i.slot_numbers) j WHERE j.value=NEW.slot_number))) AND NEW.ends_on>date('now','-3 hours') AND NOT EXISTS(SELECT 1 FROM occupancy_stays s WHERE s.owner_id=NEW.owner_id AND s.exit_on IS NULL AND s.id IS NOT NEW.stay_id AND (s.person_profile_id=NEW.person_profile_id OR (s.room_id=NEW.room_id AND s.slot_number=NEW.slot_number)) AND (NEW.starts_on<=date('now','-3 hours') OR s.planned_exit_on IS NULL OR NEW.starts_on<s.planned_exit_on)) AND length(trim(json_extract(NEW.reception_json,'$.name')))>0 AND length(trim(json_extract(NEW.reception_json,'$.role')))>0 AND length(trim(json_extract(NEW.reception_json,'$.contact')))>0 AND json_extract(NEW.reception_json,'$.contact_is_corporate')=1 AND length(trim(json_extract(NEW.reception_json,'$.duty')))>0)
)),0)=0 BEGIN SELECT RAISE(ABORT,'lodging_reservation_invalid'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_blocked_insert BEFORE INSERT ON lodging_reservations WHEN NEW.status='reserved' AND EXISTS(SELECT 1 FROM lodging_incidents i WHERE i.owner_id=NEW.owner_id AND i.property_id=NEW.property_id AND i.room_id=NEW.room_id AND i.scope_version=NEW.scope_version AND i.impedes=1 AND i.reviewed_at IS NULL AND (i.slot_numbers IS NULL OR EXISTS(SELECT 1 FROM json_each(i.slot_numbers) j WHERE j.value=NEW.slot_number))) BEGIN SELECT RAISE(ABORT,'lodging_slot_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_overlap_insert BEFORE INSERT ON lodging_reservations WHEN NEW.status='reserved' AND EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.owner_id=NEW.owner_id AND r.id<>NEW.id AND r.status IN('reserved','checked_in') AND (r.person_profile_id=NEW.person_profile_id OR (r.room_id=NEW.room_id AND r.slot_number=NEW.slot_number)) AND NEW.starts_on<r.ends_on AND r.starts_on<NEW.ends_on) BEGIN SELECT RAISE(ABORT,'lodging_reservation_interval_conflict'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_occupied_insert BEFORE INSERT ON lodging_reservations WHEN NEW.status='reserved' AND EXISTS(SELECT 1 FROM occupancy_stays s WHERE s.owner_id=NEW.owner_id AND (s.person_profile_id=NEW.person_profile_id OR (s.room_id=NEW.room_id AND s.slot_number=NEW.slot_number)) AND ((s.exit_on IS NOT NULL AND COALESCE(s.entry_on,'0001-01-01')<s.exit_on AND NEW.starts_on<s.exit_on AND COALESCE(s.entry_on,'0001-01-01')<NEW.ends_on) OR (s.exit_on IS NULL AND (NEW.starts_on<=date('now','-3 hours') OR s.planned_exit_on IS NULL OR NEW.starts_on<s.planned_exit_on)))) BEGIN SELECT RAISE(ABORT,'lodging_slot_occupied'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_blocked_update BEFORE UPDATE ON lodging_reservations WHEN NEW.status='reserved' AND NEW.last_action='transfer' AND EXISTS(SELECT 1 FROM lodging_incidents i WHERE i.owner_id=NEW.owner_id AND i.property_id=NEW.property_id AND i.room_id=NEW.room_id AND i.scope_version=NEW.scope_version AND i.impedes=1 AND i.reviewed_at IS NULL AND (i.slot_numbers IS NULL OR EXISTS(SELECT 1 FROM json_each(i.slot_numbers) j WHERE j.value=NEW.slot_number))) BEGIN SELECT RAISE(ABORT,'lodging_slot_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_overlap_update BEFORE UPDATE ON lodging_reservations WHEN NEW.status='reserved' AND NEW.last_action='transfer' AND EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.owner_id=NEW.owner_id AND r.id<>NEW.id AND r.status IN('reserved','checked_in') AND (r.person_profile_id=NEW.person_profile_id OR (r.room_id=NEW.room_id AND r.slot_number=NEW.slot_number)) AND NEW.starts_on<r.ends_on AND r.starts_on<NEW.ends_on) BEGIN SELECT RAISE(ABORT,'lodging_reservation_interval_conflict'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_occupied_update BEFORE UPDATE ON lodging_reservations WHEN NEW.status='reserved' AND NEW.last_action='transfer' AND EXISTS(SELECT 1 FROM occupancy_stays s WHERE s.owner_id=NEW.owner_id AND (s.person_profile_id=NEW.person_profile_id OR (s.room_id=NEW.room_id AND s.slot_number=NEW.slot_number)) AND ((s.exit_on IS NOT NULL AND COALESCE(s.entry_on,'0001-01-01')<s.exit_on AND NEW.starts_on<s.exit_on AND COALESCE(s.entry_on,'0001-01-01')<NEW.ends_on) OR (s.exit_on IS NULL AND (NEW.starts_on<=date('now','-3 hours') OR s.planned_exit_on IS NULL OR NEW.starts_on<s.planned_exit_on)))) BEGIN SELECT RAISE(ABORT,'lodging_slot_occupied'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reserved_capacity BEFORE UPDATE OF capacity,capacity_confirmed ON occupancy_rooms WHEN EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.owner_id=OLD.owner_id AND r.room_id=OLD.id AND r.status='reserved' AND (NEW.capacity IS NULL OR NEW.capacity_confirmed<>1 OR r.slot_number>NEW.capacity)) BEGIN SELECT RAISE(ABORT,'lodging_reserved_capacity'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reserved_property_move BEFORE UPDATE OF state_code,worksite_id,archived_at ON properties WHEN (NEW.state_code IS NOT OLD.state_code OR NEW.worksite_id IS NOT OLD.worksite_id OR NEW.archived_at IS NOT OLD.archived_at) AND EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.owner_id=OLD.owner_id AND r.property_id=OLD.id AND r.status='reserved') BEGIN SELECT RAISE(ABORT,'lodging_reserved_property'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reserved_person_move BEFORE UPDATE OF state_code,status ON person_profiles WHEN (NEW.state_code IS NOT OLD.state_code OR NEW.status<>'active') AND EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.owner_id=OLD.owner_id AND r.person_profile_id=OLD.id AND r.status='reserved') BEGIN SELECT RAISE(ABORT,'lodging_reserved_person'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_legacy_checkin_incident BEFORE INSERT ON occupancy_stays WHEN NEW.exit_on IS NULL AND EXISTS(SELECT 1 FROM lodging_incidents i WHERE i.owner_id=NEW.owner_id AND i.property_id=NEW.property_id AND i.room_id=NEW.room_id AND i.scope_version=NEW.scope_version AND i.impedes=1 AND i.reviewed_at IS NULL AND (i.slot_numbers IS NULL OR EXISTS(SELECT 1 FROM json_each(i.slot_numbers) j WHERE j.value=NEW.slot_number))) BEGIN SELECT RAISE(ABORT,'lodging_slot_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_legacy_checkin_reservation BEFORE INSERT ON occupancy_stays WHEN EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.owner_id=NEW.owner_id AND r.status='reserved' AND (r.person_profile_id=NEW.person_profile_id OR (r.room_id=NEW.room_id AND r.slot_number=NEW.slot_number)) AND COALESCE(NEW.entry_on,'0001-01-01')<r.ends_on AND r.starts_on<COALESCE(NEW.exit_on,NEW.planned_exit_on,'9999-12-31') AND NOT (r.person_profile_id=NEW.person_profile_id AND r.property_id=NEW.property_id AND r.room_id=NEW.room_id AND r.slot_number=NEW.slot_number AND r.scope_version=NEW.scope_version AND r.state_code IS NEW.state_code AND r.worksite_id IS NEW.worksite_id AND NEW.entry_on>=r.starts_on AND NEW.entry_on<r.ends_on AND r.starts_on<=date('now','-3 hours') AND date('now','-3 hours')<r.ends_on AND NEW.exit_on IS NULL)) BEGIN SELECT RAISE(ABORT,'lodging_checkin_reservation_conflict'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_legacy_checkin_consume AFTER INSERT ON occupancy_stays WHEN NEW.exit_on IS NULL BEGIN UPDATE lodging_reservations SET status='checked_in',stay_id=NEW.id,revision=revision+1,last_action='check_in',last_reason='',last_event_id=NEW.last_event_id,request_id=NEW.request_id,request_fingerprint=NEW.request_fingerprint,actor_user_id=NEW.actor_user_id,actor_name=NEW.actor_name,updated_at=NEW.updated_at WHERE owner_id=NEW.owner_id AND status='reserved' AND lodging_reservations.person_profile_id=NEW.person_profile_id AND lodging_reservations.property_id=NEW.property_id AND lodging_reservations.room_id=NEW.room_id AND lodging_reservations.slot_number=NEW.slot_number AND lodging_reservations.scope_version=NEW.scope_version AND lodging_reservations.state_code IS NEW.state_code AND lodging_reservations.worksite_id IS NEW.worksite_id AND NEW.entry_on>=lodging_reservations.starts_on AND NEW.entry_on<lodging_reservations.ends_on AND lodging_reservations.starts_on<=date('now','-3 hours') AND date('now','-3 hours')<lodging_reservations.ends_on AND NEW.exit_on IS NULL; END;
--> statement-breakpoint
CREATE TRIGGER lodging_legacy_checkout_sync AFTER UPDATE OF exit_on ON occupancy_stays WHEN OLD.exit_on IS NULL AND NEW.exit_on IS NOT NULL BEGIN UPDATE lodging_reservations SET status='checked_out',revision=revision+1,last_action='check_out',last_reason='',last_event_id=NEW.last_event_id,request_id=NEW.request_id,request_fingerprint=NEW.request_fingerprint,actor_user_id=NEW.actor_user_id,actor_name=NEW.actor_name,updated_at=NEW.updated_at WHERE owner_id=NEW.owner_id AND stay_id=NEW.id AND status='checked_in'; END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_audit_insert AFTER INSERT ON lodging_reservations BEGIN INSERT INTO lodging_reservation_events(id,reservation_id,owner_id,property_id,room_id,state_code,worksite_id,scope_version,action,revision,before_snapshot,after_snapshot,reason,actor_user_id,actor_name,request_id,request_fingerprint,created_at) VALUES(NEW.last_event_id,NEW.id,NEW.owner_id,NEW.property_id,NEW.room_id,NEW.state_code,NEW.worksite_id,NEW.scope_version,NEW.last_action,NEW.revision,'null',json_object('id',NEW.id,'person_profile_id',NEW.person_profile_id,'property_id',NEW.property_id,'room_id',NEW.room_id,'slot_number',NEW.slot_number,'state_code',NEW.state_code,'worksite_id',NEW.worksite_id,'scope_version',NEW.scope_version,'starts_on',NEW.starts_on,'ends_on',NEW.ends_on,'notes',NEW.notes,'status',NEW.status,'stay_id',NEW.stay_id,'revision',NEW.revision,'allocation_version',NEW.allocation_version,'orientation_confirmed_version',NEW.orientation_confirmed_version,'orientation_confirmed_at',NEW.orientation_confirmed_at,'reception',json(NEW.reception_json),'property',json(NEW.property_json),'person',json(NEW.person_json)),NEW.last_reason,NEW.actor_user_id,NEW.actor_name,NEW.request_id,NEW.request_fingerprint,NEW.updated_at); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_audit_update AFTER UPDATE ON lodging_reservations BEGIN INSERT INTO lodging_reservation_events(id,reservation_id,owner_id,property_id,room_id,state_code,worksite_id,scope_version,action,revision,before_snapshot,after_snapshot,reason,actor_user_id,actor_name,request_id,request_fingerprint,created_at) VALUES(NEW.last_event_id,NEW.id,NEW.owner_id,NEW.property_id,NEW.room_id,NEW.state_code,NEW.worksite_id,NEW.scope_version,NEW.last_action,NEW.revision,json_object('id',OLD.id,'person_profile_id',OLD.person_profile_id,'property_id',OLD.property_id,'room_id',OLD.room_id,'slot_number',OLD.slot_number,'state_code',OLD.state_code,'worksite_id',OLD.worksite_id,'scope_version',OLD.scope_version,'starts_on',OLD.starts_on,'ends_on',OLD.ends_on,'notes',OLD.notes,'status',OLD.status,'stay_id',OLD.stay_id,'revision',OLD.revision,'allocation_version',OLD.allocation_version,'orientation_confirmed_version',OLD.orientation_confirmed_version,'orientation_confirmed_at',OLD.orientation_confirmed_at,'reception',json(OLD.reception_json),'property',json(OLD.property_json),'person',json(OLD.person_json)),json_object('id',NEW.id,'person_profile_id',NEW.person_profile_id,'property_id',NEW.property_id,'room_id',NEW.room_id,'slot_number',NEW.slot_number,'state_code',NEW.state_code,'worksite_id',NEW.worksite_id,'scope_version',NEW.scope_version,'starts_on',NEW.starts_on,'ends_on',NEW.ends_on,'notes',NEW.notes,'status',NEW.status,'stay_id',NEW.stay_id,'revision',NEW.revision,'allocation_version',NEW.allocation_version,'orientation_confirmed_version',NEW.orientation_confirmed_version,'orientation_confirmed_at',NEW.orientation_confirmed_at,'reception',json(NEW.reception_json),'property',json(NEW.property_json),'person',json(NEW.person_json)),NEW.last_reason,NEW.actor_user_id,NEW.actor_name,NEW.request_id,NEW.request_fingerprint,NEW.updated_at); END;
--> statement-breakpoint
CREATE TRIGGER lodging_reservation_event_valid BEFORE INSERT ON lodging_reservation_events WHEN NOT(json_valid(NEW.before_snapshot) AND json_valid(NEW.after_snapshot) AND EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.id=NEW.reservation_id AND r.owner_id=NEW.owner_id AND r.property_id=NEW.property_id AND r.room_id=NEW.room_id AND r.scope_version=NEW.scope_version AND r.revision=NEW.revision AND r.last_event_id=NEW.id AND r.last_action=NEW.action AND r.request_id=NEW.request_id AND r.request_fingerprint=NEW.request_fingerprint)) BEGIN SELECT RAISE(ABORT,'lodging_reservation_event_invalid'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_inventory_rulesets_no_update BEFORE UPDATE ON lodging_inventory_rulesets
BEGIN SELECT RAISE(ABORT,'lodging_inventory_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_inventory_rulesets_no_delete BEFORE DELETE ON lodging_inventory_rulesets
BEGIN SELECT RAISE(ABORT,'lodging_inventory_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_inventory_pin_validate_insert BEFORE INSERT ON lodging_inventory_rule_pins
WHEN NEW.revision<>COALESCE((SELECT revision FROM lodging_inventory_rule_pins
  WHERE owner_id=NEW.owner_id AND worksite_id=NEW.worksite_id AND category=NEW.category),0)+1
OR NOT EXISTS(SELECT 1 FROM lodging_inventory_rulesets WHERE id=NEW.ruleset_id AND owner_id=NEW.owner_id
  AND worksite_id=NEW.worksite_id AND category=NEW.category)
BEGIN SELECT RAISE(ABORT,'lodging_inventory_pin_invalid'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_inventory_pin_validate_update BEFORE UPDATE ON lodging_inventory_rule_pins
WHEN NEW.owner_id<>OLD.owner_id OR NEW.worksite_id<>OLD.worksite_id OR NEW.category<>OLD.category
OR NEW.revision<>OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM lodging_inventory_rulesets
  WHERE id=NEW.ruleset_id AND owner_id=NEW.owner_id AND worksite_id=NEW.worksite_id AND category=NEW.category)
BEGIN SELECT RAISE(ABORT,'lodging_inventory_pin_invalid'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_inventory_pins_no_delete BEFORE DELETE ON lodging_inventory_rule_pins
BEGIN SELECT RAISE(ABORT,'lodging_inventory_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_incident_events_no_update BEFORE UPDATE ON lodging_incident_events
BEGIN SELECT RAISE(ABORT,'lodging_incident_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_incident_events_no_delete BEFORE DELETE ON lodging_incident_events
BEGIN SELECT RAISE(ABORT,'lodging_incident_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lodging_incidents_no_delete BEFORE DELETE ON lodging_incidents
BEGIN SELECT RAISE(ABORT,'lodging_incident_history_immutable'); END;
