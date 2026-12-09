-- Homologação da hospedagem. A aplicação continua usando D1 e R2.
-- Os UUIDs são os do cadastro de origem. Esta migração não importa dados nem expõe a API.
create schema mobiliza_hospedagem;
revoke all on schema mobiliza_hospedagem from public, anon, authenticated, service_role;

create table mobiliza_hospedagem.properties (
  owner_id text not null check (btrim(owner_id) <> ''),
  id uuid not null,
  name text not null check (btrim(name) <> ''),
  worksite_id uuid,
  scope_version integer not null default 0 check (scope_version >= 0),
  archived_at timestamptz,
  primary key (owner_id, id)
);

create table mobiliza_hospedagem.rooms (
  owner_id text not null,
  id uuid not null,
  property_id uuid not null,
  name text not null check (btrim(name) <> ''),
  capacity smallint check (capacity between 0 and 200),
  scope_version integer not null default 0 check (scope_version >= 0),
  primary key (owner_id, id),
  unique (owner_id, property_id, id),
  foreign key (owner_id, property_id)
    references mobiliza_hospedagem.properties (owner_id, id)
);

-- O número do leito é local ao quarto. A capacidade a confirmar é representada por NULL.
create table mobiliza_hospedagem.beds (
  owner_id text not null,
  property_id uuid not null,
  room_id uuid not null,
  slot_number smallint not null check (slot_number between 1 and 200),
  primary key (owner_id, property_id, room_id, slot_number),
  foreign key (owner_id, property_id, room_id)
    references mobiliza_hospedagem.rooms (owner_id, property_id, id)
);

create table mobiliza_hospedagem.guests (
  owner_id text not null check (btrim(owner_id) <> ''),
  id uuid not null,
  display_name text not null check (btrim(display_name) <> ''),
  name_pending boolean not null default false,
  current_photo_asset_id uuid,
  primary key (owner_id, id)
);

-- A foto do hóspede permanece privada no armazenamento de origem. O leito aponta para a estadia.
create table mobiliza_hospedagem.stays (
  owner_id text not null,
  id uuid not null,
  property_id uuid not null,
  room_id uuid not null,
  slot_number smallint not null,
  guest_id uuid not null,
  scope_version integer not null default 0 check (scope_version >= 0),
  entry_on date,
  exit_on date,
  recorded_at timestamptz not null,
  primary key (owner_id, id),
  foreign key (owner_id, property_id, room_id, slot_number)
    references mobiliza_hospedagem.beds (owner_id, property_id, room_id, slot_number),
  foreign key (owner_id, guest_id)
    references mobiliza_hospedagem.guests (owner_id, id),
  check (exit_on is null or entry_on is null or exit_on >= entry_on)
);

create unique index lodging_stays_active_bed
  on mobiliza_hospedagem.stays (owner_id, property_id, room_id, slot_number)
  where exit_on is null;
create unique index lodging_stays_active_guest
  on mobiliza_hospedagem.stays (owner_id, guest_id)
  where exit_on is null;
create index lodging_stays_bed_history
  on mobiliza_hospedagem.stays (owner_id, property_id, room_id, slot_number, entry_on);
create index lodging_stays_guest_history
  on mobiliza_hospedagem.stays (owner_id, guest_id, entry_on);

create table mobiliza_hospedagem.lodging_environment_photos (
  owner_id text not null,
  id uuid not null,
  property_id uuid not null,
  scope_version integer not null check (scope_version >= 0),
  environment text not null check (char_length(btrim(environment)) between 1 and 100),
  environment_key text not null check (char_length(btrim(environment_key)) between 1 and 100),
  object_key text not null unique check (char_length(object_key) between 1 and 1024 and object_key !~ '^([./]|[a-zA-Z][a-zA-Z0-9+.-]*:)'),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size integer not null check (size between 1 and 4194304),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null,
  uploaded_by text not null check (btrim(uploaded_by) <> ''),
  request_id uuid not null,
  primary key (owner_id, id),
  unique (owner_id, request_id),
  foreign key (owner_id, property_id)
    references mobiliza_hospedagem.properties (owner_id, id)
);

create index lodging_environment_photos_gallery
  on mobiliza_hospedagem.lodging_environment_photos
  (owner_id, property_id, scope_version, created_at desc, id desc);

-- Vínculo opcional, preenchido somente depois de conferir a fonte de RH.
-- Colaborador e empregador usam IDs dos cadastros de origem. Um vínculo revogado fica no histórico.
create table mobiliza_hospedagem.employee_registration_links (
  owner_id text not null,
  id uuid not null,
  guest_id uuid not null,
  employee_profile_id uuid not null,
  employer_id uuid not null,
  registration text not null check (registration = btrim(registration) and char_length(registration) between 1 and 120),
  source_system text not null check (btrim(source_system) <> ''),
  source_record_id text not null check (btrim(source_record_id) <> ''),
  verified_by text not null check (btrim(verified_by) <> ''),
  verified_at timestamptz not null,
  revoked_by text check (btrim(revoked_by) <> ''),
  revoked_at timestamptz,
  primary key (owner_id, id),
  foreign key (owner_id, guest_id)
    references mobiliza_hospedagem.guests (owner_id, id),
  check ((revoked_by is null) = (revoked_at is null)),
  check (revoked_at is null or revoked_at >= verified_at)
);

create unique index lodging_employee_link_active_guest
  on mobiliza_hospedagem.employee_registration_links (owner_id, guest_id)
  where revoked_at is null;
create unique index lodging_employee_link_active_employee
  on mobiliza_hospedagem.employee_registration_links (owner_id, employee_profile_id)
  where revoked_at is null;
create unique index lodging_employee_link_active_registration
  on mobiliza_hospedagem.employee_registration_links (owner_id, employer_id, registration)
  where revoked_at is null;
create index lodging_employee_link_guest_history
  on mobiliza_hospedagem.employee_registration_links (owner_id, guest_id, verified_at);

alter table mobiliza_hospedagem.properties enable row level security;
alter table mobiliza_hospedagem.rooms enable row level security;
alter table mobiliza_hospedagem.beds enable row level security;
alter table mobiliza_hospedagem.guests enable row level security;
alter table mobiliza_hospedagem.stays enable row level security;
alter table mobiliza_hospedagem.lodging_environment_photos enable row level security;
alter table mobiliza_hospedagem.employee_registration_links enable row level security;
revoke all on all tables in schema mobiliza_hospedagem from public, anon, authenticated, service_role;

comment on schema mobiliza_hospedagem is
  'Estrutura privada de homologação da hospedagem. O Mobíliza mantém os fluxos ativos em D1 e R2.';
comment on column mobiliza_hospedagem.lodging_environment_photos.object_key is
  'Chave de objeto privado no armazenamento de origem. O arquivo não é importado por esta migração.';
