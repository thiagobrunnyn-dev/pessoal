-- LOCAL SYNTHETIC POSTGRES TEST FIXTURE ONLY. No production row data.
-- Fails if app already exists; never drops or overwrites a schema.
BEGIN;
CREATE SCHEMA app;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE TABLE app.laundry_automation_state (
 owner_id text NOT NULL,
 last_run_at timestamp with time zone NOT NULL,
 last_result jsonb DEFAULT '{}'::jsonb NOT NULL
);
ALTER TABLE app.laundry_automation_state ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_commands (
 id text NOT NULL,
 actor_id text NOT NULL,
 fingerprint text NOT NULL,
 result jsonb NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_commands ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_events (
 id text NOT NULL,
 rol_id text NOT NULL,
 action text NOT NULL,
 actor_id text NOT NULL,
 actor_name text NOT NULL,
 actor_photo text,
 data jsonb DEFAULT '{}'::jsonb NOT NULL,
 file_id text,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_events ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_files (
 id text NOT NULL,
 owner_id text NOT NULL,
 rol_id text NOT NULL,
 actor_id text NOT NULL,
 object_key text NOT NULL,
 mime text NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_files ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_manifests (
 id text NOT NULL,
 owner_id text NOT NULL,
 point_id text NOT NULL,
 vehicle_id text NOT NULL,
 status text DEFAULT 'loading'::text NOT NULL,
 revision integer DEFAULT 1 NOT NULL,
 departed_at timestamp with time zone,
 arrived_at timestamp with time zone,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_manifests ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_outbox (
 id text NOT NULL,
 rol_id text NOT NULL,
 kind text NOT NULL,
 payload jsonb NOT NULL,
 status text DEFAULT 'queued'::text NOT NULL,
 attempts integer DEFAULT 0 NOT NULL,
 provider_id text,
 last_error text,
 updated_at timestamp with time zone DEFAULT now() NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_outbox ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_pieces (
 id text NOT NULL,
 rol_id text NOT NULL,
 item text NOT NULL,
 ordinal integer NOT NULL,
 washed_at timestamp with time zone,
 returned_at timestamp with time zone,
 separated_at timestamp with time zone,
 tag_id text
);
ALTER TABLE app.laundry_pieces ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_points (
 id text NOT NULL,
 owner_id text NOT NULL,
 property_id text NOT NULL,
 client_id text NOT NULL,
 cost_center_id text NOT NULL,
 name text NOT NULL,
 address text NOT NULL,
 city text NOT NULL,
 destination text NOT NULL,
 token text NOT NULL,
 active boolean DEFAULT true NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_points ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_profiles (
 id text NOT NULL,
 owner_id text NOT NULL,
 user_id text NOT NULL,
 client_id text NOT NULL,
 point_id text NOT NULL,
 person_id text,
 registration text NOT NULL,
 name text NOT NULL,
 job text NOT NULL,
 room text NOT NULL,
 whatsapp text NOT NULL,
 republic text NOT NULL,
 consent boolean DEFAULT false NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_profiles ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.laundry_rols (
 id text NOT NULL,
 owner_id text NOT NULL,
 profile_id text NOT NULL,
 point_id text NOT NULL,
 protocol text NOT NULL,
 week_start text NOT NULL,
 stage text DEFAULT 'posted'::text NOT NULL,
 revision integer DEFAULT 1 NOT NULL,
 snapshot jsonb NOT NULL,
 items jsonb NOT NULL,
 received_items jsonb,
 packed_items jsonb,
 package_id text,
 manifest_id text,
 pickup_hash text,
 pickup_secret text,
 pickup_failures integer DEFAULT 0 NOT NULL,
 pickup_locked_until timestamp with time zone,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 updated_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.laundry_rols ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_catalog (
 sync_id text NOT NULL,
 external_id text NOT NULL,
 name text NOT NULL,
 active boolean NOT NULL,
 data jsonb NOT NULL
);
ALTER TABLE app.omie_catalog ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_connections (
 owner_id text NOT NULL,
 company_code text,
 company_name text,
 company_document text,
 verified_at timestamp with time zone,
 heartbeat_at timestamp with time zone,
 blocked_until timestamp with time zone,
 next_call_at timestamp with time zone DEFAULT now() NOT NULL,
 day date DEFAULT CURRENT_DATE NOT NULL,
 daily_calls integer DEFAULT 0 NOT NULL,
 daily_limit integer DEFAULT 80 NOT NULL,
 enabled boolean DEFAULT true NOT NULL
);
ALTER TABLE app.omie_connections ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_cost_rows (
 run_id text NOT NULL,
 external_id text NOT NULL,
 data jsonb NOT NULL
);
ALTER TABLE app.omie_cost_rows ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_cost_runs (
 id text NOT NULL,
 owner_id text NOT NULL,
 department_id text NOT NULL,
 department_name text NOT NULL,
 company_code text NOT NULL,
 date_from date NOT NULL,
 date_to date NOT NULL,
 status text DEFAULT 'queued'::text NOT NULL,
 progress jsonb DEFAULT '{}'::jsonb NOT NULL,
 error text,
 actor_id text NOT NULL,
 actor_guard jsonb NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 completed_at timestamp with time zone
);
ALTER TABLE app.omie_cost_runs ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_cost_seen (
 run_id text NOT NULL,
 source text NOT NULL,
 external_id text NOT NULL
);
ALTER TABLE app.omie_cost_seen ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_events (
 id text NOT NULL,
 owner_id text NOT NULL,
 order_id text,
 action text NOT NULL,
 actor_name text NOT NULL,
 detail text NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE app.omie_events ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_jobs (
 id text NOT NULL,
 owner_id text NOT NULL,
 kind text NOT NULL,
 sync_id text,
 order_id text,
 payload jsonb NOT NULL,
 fingerprint text NOT NULL,
 status text DEFAULT 'queued'::text NOT NULL,
 attempts integer DEFAULT 0 NOT NULL,
 available_at timestamp with time zone DEFAULT now() NOT NULL,
 lease text,
 claimed_at timestamp with time zone,
 completed_at timestamp with time zone,
 last_error text,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 cost_run_id text
);
ALTER TABLE app.omie_jobs ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_orders (
 id text NOT NULL,
 owner_id text NOT NULL,
 intake_id text,
 intake_revision bigint NOT NULL,
 integration_code text NOT NULL,
 company_code text NOT NULL,
 payload jsonb NOT NULL,
 reviewed jsonb NOT NULL,
 actor_id text NOT NULL,
 actor_name text NOT NULL,
 actor_guard jsonb NOT NULL,
 status text DEFAULT 'queued'::text NOT NULL,
 omie_id text,
 number text,
 stage text,
 last_error text,
 last_checked_at timestamp with time zone,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 updated_at timestamp with time zone DEFAULT now() NOT NULL,
 facility_request_id text,
 facility_snapshot jsonb
);
ALTER TABLE app.omie_orders ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_syncs (
 id text NOT NULL,
 owner_id text NOT NULL,
 kind text NOT NULL,
 status text DEFAULT 'queued'::text NOT NULL,
 page integer DEFAULT 0 NOT NULL,
 pages integer,
 total integer,
 error text,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 completed_at timestamp with time zone
);
ALTER TABLE app.omie_syncs ENABLE ROW LEVEL SECURITY;
CREATE TABLE app.omie_webhooks (
 owner_id text NOT NULL,
 fingerprint text NOT NULL,
 topic text NOT NULL,
 received_at timestamp with time zone DEFAULT now() NOT NULL,
 processed_at timestamp with time zone
);
ALTER TABLE app.omie_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.laundry_automation_state ADD CONSTRAINT laundry_automation_state_pkey PRIMARY KEY (owner_id);
ALTER TABLE app.laundry_commands ADD CONSTRAINT laundry_commands_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_events ADD CONSTRAINT laundry_events_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_files ADD CONSTRAINT laundry_files_object_key_key UNIQUE (object_key);
ALTER TABLE app.laundry_files ADD CONSTRAINT laundry_files_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_manifests ADD CONSTRAINT laundry_manifests_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_manifests ADD CONSTRAINT laundry_manifests_status_check CHECK (status = ANY (ARRAY['loading'::text, 'departed'::text, 'arrived'::text, 'delivered'::text]));
ALTER TABLE app.laundry_outbox ADD CONSTRAINT laundry_outbox_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_outbox ADD CONSTRAINT laundry_outbox_rol_id_kind_key UNIQUE (rol_id, kind);
ALTER TABLE app.laundry_outbox ADD CONSTRAINT laundry_outbox_status_check CHECK (status = ANY (ARRAY['queued'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'uncertain'::text]));
ALTER TABLE app.laundry_pieces ADD CONSTRAINT laundry_pieces_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_pieces ADD CONSTRAINT laundry_pieces_rol_id_item_ordinal_key UNIQUE (rol_id, item, ordinal);
ALTER TABLE app.laundry_points ADD CONSTRAINT laundry_points_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_points ADD CONSTRAINT laundry_points_token_key UNIQUE (token);
ALTER TABLE app.laundry_profiles ADD CONSTRAINT laundry_profiles_owner_id_client_id_registration_key UNIQUE (owner_id, client_id, registration);
ALTER TABLE app.laundry_profiles ADD CONSTRAINT laundry_profiles_owner_id_user_id_key UNIQUE (owner_id, user_id);
ALTER TABLE app.laundry_profiles ADD CONSTRAINT laundry_profiles_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_rols ADD CONSTRAINT laundry_rols_package_id_key UNIQUE (package_id);
ALTER TABLE app.laundry_rols ADD CONSTRAINT laundry_rols_pkey PRIMARY KEY (id);
ALTER TABLE app.laundry_rols ADD CONSTRAINT laundry_rols_protocol_key UNIQUE (protocol);
ALTER TABLE app.laundry_rols ADD CONSTRAINT laundry_rols_stage_check CHECK (stage = ANY (ARRAY['posted'::text, 'collected'::text, 'outbound'::text, 'received'::text, 'washed'::text, 'packed'::text, 'return_departed'::text, 'at_destination'::text, 'delivered'::text, 'completed'::text]));
ALTER TABLE app.omie_catalog ADD CONSTRAINT omie_catalog_pkey PRIMARY KEY (sync_id, external_id);
ALTER TABLE app.omie_connections ADD CONSTRAINT omie_connections_daily_limit_check CHECK (daily_limit >= 1 AND daily_limit <= 10000);
ALTER TABLE app.omie_connections ADD CONSTRAINT omie_connections_pkey PRIMARY KEY (owner_id);
ALTER TABLE app.omie_cost_rows ADD CONSTRAINT omie_cost_rows_pkey PRIMARY KEY (run_id, external_id);
ALTER TABLE app.omie_cost_runs ADD CONSTRAINT omie_cost_runs_check CHECK (date_to >= date_from AND (date_to - date_from) <= 92);
ALTER TABLE app.omie_cost_runs ADD CONSTRAINT omie_cost_runs_pkey PRIMARY KEY (id);
ALTER TABLE app.omie_cost_runs ADD CONSTRAINT omie_cost_runs_status_check CHECK (status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'error'::text]));
ALTER TABLE app.omie_cost_seen ADD CONSTRAINT omie_cost_seen_pkey PRIMARY KEY (run_id, source, external_id);
ALTER TABLE app.omie_events ADD CONSTRAINT omie_events_pkey PRIMARY KEY (id);
ALTER TABLE app.omie_jobs ADD CONSTRAINT omie_jobs_kind_check CHECK (kind = ANY (ARRAY['catalog'::text, 'create'::text, 'check'::text, 'cost'::text]));
ALTER TABLE app.omie_jobs ADD CONSTRAINT omie_jobs_pkey PRIMARY KEY (id);
ALTER TABLE app.omie_jobs ADD CONSTRAINT omie_jobs_status_check CHECK (status = ANY (ARRAY['queued'::text, 'sending'::text, 'done'::text, 'error'::text, 'uncertain'::text, 'cancelled'::text]));
ALTER TABLE app.omie_orders ADD CONSTRAINT omie_order_source CHECK (intake_id IS NOT NULL AND facility_request_id IS NULL AND facility_snapshot IS NULL OR intake_id IS NULL AND facility_request_id IS NOT NULL AND facility_snapshot IS NOT NULL);
ALTER TABLE app.omie_orders ADD CONSTRAINT omie_orders_owner_id_intake_id_key UNIQUE (owner_id, intake_id);
ALTER TABLE app.omie_orders ADD CONSTRAINT omie_orders_owner_id_integration_code_key UNIQUE (owner_id, integration_code);
ALTER TABLE app.omie_orders ADD CONSTRAINT omie_orders_pkey PRIMARY KEY (id);
ALTER TABLE app.omie_orders ADD CONSTRAINT omie_orders_status_check CHECK (status = ANY (ARRAY['queued'::text, 'sending'::text, 'synced'::text, 'uncertain'::text, 'error'::text, 'blocked'::text]));
ALTER TABLE app.omie_syncs ADD CONSTRAINT omie_syncs_kind_check CHECK (kind = ANY (ARRAY['company'::text, 'partners'::text, 'products'::text, 'stock'::text, 'categories'::text, 'departments'::text, 'terms'::text]));
ALTER TABLE app.omie_syncs ADD CONSTRAINT omie_syncs_pkey PRIMARY KEY (id);
ALTER TABLE app.omie_syncs ADD CONSTRAINT omie_syncs_status_check CHECK (status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'error'::text]));
ALTER TABLE app.omie_webhooks ADD CONSTRAINT omie_webhooks_pkey PRIMARY KEY (owner_id, fingerprint);
ALTER TABLE app.laundry_events ADD CONSTRAINT laundry_events_file_id_fkey FOREIGN KEY (file_id) REFERENCES app.laundry_files(id);
ALTER TABLE app.laundry_events ADD CONSTRAINT laundry_events_rol_id_fkey FOREIGN KEY (rol_id) REFERENCES app.laundry_rols(id);
ALTER TABLE app.laundry_files ADD CONSTRAINT laundry_files_rol_id_fkey FOREIGN KEY (rol_id) REFERENCES app.laundry_rols(id);
ALTER TABLE app.laundry_manifests ADD CONSTRAINT laundry_manifests_point_id_fkey FOREIGN KEY (point_id) REFERENCES app.laundry_points(id);
-- External FK omitted only in isolated fixture: laundry_manifests_vehicle_id_fkey
ALTER TABLE app.laundry_outbox ADD CONSTRAINT laundry_outbox_rol_id_fkey FOREIGN KEY (rol_id) REFERENCES app.laundry_rols(id);
ALTER TABLE app.laundry_pieces ADD CONSTRAINT laundry_pieces_rol_id_fkey FOREIGN KEY (rol_id) REFERENCES app.laundry_rols(id);
ALTER TABLE app.laundry_pieces ADD CONSTRAINT laundry_pieces_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES app.laundry_pieces(id);
-- External FK omitted only in isolated fixture: laundry_points_client_id_fkey
-- External FK omitted only in isolated fixture: laundry_points_cost_center_id_fkey
-- External FK omitted only in isolated fixture: laundry_points_property_id_fkey
-- External FK omitted only in isolated fixture: laundry_profiles_client_id_fkey
-- External FK omitted only in isolated fixture: laundry_profiles_person_id_fkey
ALTER TABLE app.laundry_profiles ADD CONSTRAINT laundry_profiles_point_id_fkey FOREIGN KEY (point_id) REFERENCES app.laundry_points(id);
ALTER TABLE app.laundry_rols ADD CONSTRAINT laundry_rols_manifest_id_fkey FOREIGN KEY (manifest_id) REFERENCES app.laundry_manifests(id);
ALTER TABLE app.laundry_rols ADD CONSTRAINT laundry_rols_point_id_fkey FOREIGN KEY (point_id) REFERENCES app.laundry_points(id);
ALTER TABLE app.laundry_rols ADD CONSTRAINT laundry_rols_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.laundry_profiles(id);
ALTER TABLE app.omie_catalog ADD CONSTRAINT omie_catalog_sync_id_fkey FOREIGN KEY (sync_id) REFERENCES app.omie_syncs(id);
ALTER TABLE app.omie_cost_rows ADD CONSTRAINT omie_cost_rows_run_id_fkey FOREIGN KEY (run_id) REFERENCES app.omie_cost_runs(id);
ALTER TABLE app.omie_cost_runs ADD CONSTRAINT omie_cost_runs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES app.omie_connections(owner_id);
ALTER TABLE app.omie_cost_seen ADD CONSTRAINT omie_cost_seen_run_id_fkey FOREIGN KEY (run_id) REFERENCES app.omie_cost_runs(id);
ALTER TABLE app.omie_events ADD CONSTRAINT omie_events_order_id_fkey FOREIGN KEY (order_id) REFERENCES app.omie_orders(id);
ALTER TABLE app.omie_jobs ADD CONSTRAINT omie_jobs_cost_run_id_fkey FOREIGN KEY (cost_run_id) REFERENCES app.omie_cost_runs(id);
ALTER TABLE app.omie_jobs ADD CONSTRAINT omie_jobs_order_id_fkey FOREIGN KEY (order_id) REFERENCES app.omie_orders(id);
ALTER TABLE app.omie_jobs ADD CONSTRAINT omie_jobs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES app.omie_connections(owner_id);
ALTER TABLE app.omie_jobs ADD CONSTRAINT omie_jobs_sync_id_fkey FOREIGN KEY (sync_id) REFERENCES app.omie_syncs(id);
-- External FK omitted only in isolated fixture: omie_facility_owner_fk
-- External FK omitted only in isolated fixture: omie_orders_intake_id_fkey
ALTER TABLE app.omie_orders ADD CONSTRAINT omie_orders_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES app.omie_connections(owner_id);
ALTER TABLE app.omie_syncs ADD CONSTRAINT omie_syncs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES app.omie_connections(owner_id);
ALTER TABLE app.omie_webhooks ADD CONSTRAINT omie_webhooks_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES app.omie_connections(owner_id);
CREATE INDEX laundry_events_file ON app.laundry_events USING btree (file_id);
CREATE INDEX laundry_events_rol ON app.laundry_events USING btree (rol_id, created_at);
CREATE INDEX laundry_files_rol ON app.laundry_files USING btree (rol_id);
CREATE INDEX laundry_manifests_owner ON app.laundry_manifests USING btree (owner_id, created_at);
CREATE INDEX laundry_manifests_point ON app.laundry_manifests USING btree (point_id);
CREATE INDEX laundry_manifests_vehicle ON app.laundry_manifests USING btree (vehicle_id);
CREATE INDEX laundry_outbox_status ON app.laundry_outbox USING btree (status, created_at);
CREATE UNIQUE INDEX laundry_pieces_reusable_tag ON app.laundry_pieces USING btree (rol_id, tag_id) WHERE (tag_id IS NOT NULL);
CREATE INDEX laundry_pieces_tag ON app.laundry_pieces USING btree (tag_id);
CREATE INDEX laundry_points_client ON app.laundry_points USING btree (client_id);
CREATE INDEX laundry_points_cost_center ON app.laundry_points USING btree (cost_center_id);
CREATE INDEX laundry_points_owner ON app.laundry_points USING btree (owner_id);
CREATE INDEX laundry_points_property ON app.laundry_points USING btree (property_id);
CREATE INDEX laundry_profiles_client ON app.laundry_profiles USING btree (client_id);
CREATE INDEX laundry_profiles_person ON app.laundry_profiles USING btree (person_id);
CREATE INDEX laundry_profiles_point ON app.laundry_profiles USING btree (point_id);
CREATE INDEX laundry_rols_manifest ON app.laundry_rols USING btree (manifest_id);
CREATE INDEX laundry_rols_owner_stage ON app.laundry_rols USING btree (owner_id, stage, created_at);
CREATE INDEX laundry_rols_point ON app.laundry_rols USING btree (point_id);
CREATE INDEX laundry_rols_profile_week ON app.laundry_rols USING btree (profile_id, week_start);
CREATE UNIQUE INDEX omie_cost_active ON app.omie_cost_runs USING btree (owner_id, department_id, date_from, date_to) WHERE (status = ANY (ARRAY['queued'::text, 'running'::text]));
CREATE INDEX omie_cost_latest ON app.omie_cost_runs USING btree (owner_id, department_id, date_from, date_to, created_at DESC);
CREATE INDEX omie_events_history ON app.omie_events USING btree (owner_id, created_at DESC);
CREATE INDEX omie_events_order ON app.omie_events USING btree (order_id, created_at DESC);
CREATE INDEX omie_jobs_cost_run ON app.omie_jobs USING btree (cost_run_id) WHERE (cost_run_id IS NOT NULL);
CREATE INDEX omie_jobs_fingerprint ON app.omie_jobs USING btree (owner_id, fingerprint, claimed_at DESC);
CREATE INDEX omie_jobs_order ON app.omie_jobs USING btree (order_id);
CREATE INDEX omie_jobs_ready ON app.omie_jobs USING btree (owner_id, available_at, created_at) WHERE (status = 'queued'::text);
CREATE INDEX omie_jobs_sync ON app.omie_jobs USING btree (sync_id);
CREATE UNIQUE INDEX omie_one_flight ON app.omie_jobs USING btree (owner_id) WHERE (status = 'sending'::text);
CREATE UNIQUE INDEX omie_pending_check ON app.omie_jobs USING btree (order_id) WHERE ((kind = 'check'::text) AND (status = ANY (ARRAY['queued'::text, 'sending'::text])));
CREATE UNIQUE INDEX omie_facility_order ON app.omie_orders USING btree (owner_id, facility_request_id) WHERE (facility_request_id IS NOT NULL);
CREATE INDEX omie_orders_refresh ON app.omie_orders USING btree (owner_id, last_checked_at) WHERE (status = ANY (ARRAY['synced'::text, 'uncertain'::text]));
CREATE UNIQUE INDEX omie_sync_active ON app.omie_syncs USING btree (owner_id, kind) WHERE (status = ANY (ARRAY['queued'::text, 'running'::text]));
CREATE INDEX omie_sync_latest ON app.omie_syncs USING btree (owner_id, kind, completed_at DESC) WHERE (status = 'done'::text);
CREATE INDEX omie_webhooks_pending ON app.omie_webhooks USING btree (owner_id, received_at) WHERE (processed_at IS NULL);
-- Minimal invitation parent: secret/token columns are deliberately absent.
CREATE TABLE app.request_invitations (id text PRIMARY KEY,owner_id text NOT NULL);
CREATE TABLE app.request_message_outbox (id text PRIMARY KEY,invitation_id text NOT NULL REFERENCES app.request_invitations(id),kind text NOT NULL CHECK(kind IN ('invitation','receipt')),status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','uncertain','failed')),attempts integer NOT NULL DEFAULT 0,provider_id text,last_error text,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE app.request_message_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,message_id text NOT NULL REFERENCES app.request_message_outbox(id),status text NOT NULL,provider_id text,note text,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE app.request_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.request_message_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.request_message_events ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION app.request_message_audit() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
 IF TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
  INSERT INTO app.request_message_events(message_id,status,provider_id,note) VALUES(NEW.id,NEW.status,NEW.provider_id,NEW.last_error);
 END IF;
 RETURN NEW;
END $function$;
CREATE TRIGGER request_message_audit AFTER INSERT OR UPDATE ON app.request_message_outbox FOR EACH ROW EXECUTE FUNCTION app.request_message_audit();
COMMIT;
