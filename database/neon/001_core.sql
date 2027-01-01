-- Soft-Dental: initial schema for an empty Neon development branch.
-- Apply once as the migration owner. No application grants or patient data.
begin;

create extension if not exists btree_gist;
create schema soft_dental;
revoke all on schema soft_dental from public;
set local search_path = pg_catalog, soft_dental, public;

create type soft_dental.staff_role as enum ('admin', 'doctor', 'receptionist');
create type soft_dental.appointment_status as enum (
  'pending', 'confirmed', 'waiting', 'in_progress',
  'completed', 'cancelled', 'no_show'
);

create table soft_dental.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  timezone text not null,
  phone text,
  email text,
  address text,
  created_at timestamptz not null default now()
);

-- Store the verified identity from the future authentication provider,
-- not passwords, and never associate staff by an unverified email address.
create table soft_dental.staff (
  id uuid primary key default gen_random_uuid(),
  auth_issuer text not null check (btrim(auth_issuer) <> ''),
  auth_subject text not null check (btrim(auth_subject) <> ''),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  unique (auth_issuer, auth_subject)
);

create table soft_dental.clinic_members (
  clinic_id uuid references soft_dental.clinics(id),
  staff_id uuid references soft_dental.staff(id),
  role soft_dental.staff_role not null,
  active boolean not null default true,
  primary key (clinic_id, staff_id)
);

create table soft_dental.patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references soft_dental.clinics(id),
  record_number bigint generated always as identity,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  birth_date date,
  phone text not null check (char_length(btrim(phone)) between 7 and 30),
  whatsapp text,
  email text check (
    email is null or (
      char_length(email) <= 320 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    )
  ),
  sex text not null default 'unspecified' check (sex in ('female', 'male', 'other', 'unspecified')),
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  unique (clinic_id, record_number)
);

create index patients_clinic_name_idx on soft_dental.patients (clinic_id, full_name);

create table soft_dental.services (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references soft_dental.clinics(id),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text,
  category text,
  min_price numeric(12, 2) not null check (min_price >= 0),
  max_price numeric(12, 2) check (max_price >= min_price),
  duration_minutes integer not null default 60 check (duration_minutes between 5 and 480),
  active boolean not null default true,
  unique (clinic_id, id),
  unique (clinic_id, name)
);

-- Weekly local hours. Multiple non-overlapping segments support a lunch break.
create table soft_dental.clinic_hours (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references soft_dental.clinics(id),
  iso_weekday smallint not null check (iso_weekday between 1 and 7),
  opens_minute integer not null check (opens_minute between 0 and 1439),
  closes_minute integer not null check (closes_minute between 1 and 1440),
  check (opens_minute < closes_minute),
  exclude using gist (
    clinic_id with =,
    iso_weekday with =,
    (int4range(opens_minute, closes_minute, '[)')) with &&
  )
);

create table soft_dental.clinic_closures (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references soft_dental.clinics(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  check (isfinite(starts_at) and isfinite(ends_at) and starts_at < ends_at)
);

create index clinic_closures_start_idx on soft_dental.clinic_closures (clinic_id, starts_at);

create table soft_dental.appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references soft_dental.clinics(id),
  patient_id uuid,
  service_id uuid,
  created_by uuid,
  contact_name text check (char_length(btrim(contact_name)) between 2 and 120),
  contact_phone text,
  contact_email text check (
    contact_email is null or (
      char_length(contact_email) <= 320
      and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    )
  ),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status soft_dental.appointment_status not null default 'pending',
  reason text,
  notes text,
  source text not null default 'admin' check (source in ('admin', 'website')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (clinic_id, patient_id) references soft_dental.patients(clinic_id, id),
  foreign key (clinic_id, service_id) references soft_dental.services(clinic_id, id),
  foreign key (clinic_id, created_by) references soft_dental.clinic_members(clinic_id, staff_id),
  check (patient_id is not null or contact_name is not null),
  check (
    isfinite(starts_at) and isfinite(ends_at)
    and ends_at - starts_at between interval '5 minutes' and interval '8 hours'
  ),
  -- One bookable resource per clinic. Half-open ranges allow back-to-back visits.
  constraint appointments_no_overlap exclude using gist (
    clinic_id with =,
    (tstzrange(starts_at, ends_at, '[)')) with &&
  ) where (status not in ('cancelled', 'no_show'))
);

create index appointments_clinic_start_idx on soft_dental.appointments (clinic_id, starts_at);
create index appointments_patient_idx on soft_dental.appointments (clinic_id, patient_id, starts_at desc);

create function soft_dental.touch_appointment()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create trigger appointments_updated_at before update on soft_dental.appointments
for each row execute function soft_dental.touch_appointment();

revoke execute on function soft_dental.touch_appointment() from public;
revoke all on all tables in schema soft_dental from public;
revoke all on all sequences in schema soft_dental from public;

insert into soft_dental.clinics (id, name, timezone)
values ('00000000-0000-0000-0000-000000000001', 'Soft-Dental', 'America/Mexico_City');

commit;
