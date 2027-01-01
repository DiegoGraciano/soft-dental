-- Apply after 003_portal.sql, using the owner on a development branch.
begin;

alter table soft_dental.patients
  add column updated_at timestamptz not null default clock_timestamp(),
  add column created_by uuid,
  add foreign key (clinic_id, created_by) references soft_dental.clinic_members(clinic_id, staff_id);

create index appointments_patient_clinic_start
  on soft_dental.appointments(clinic_id, patient_id, starts_at);

create table soft_dental.patient_deactivations (
  patient_id uuid not null references soft_dental.patients(id),
  changed_by uuid not null references soft_dental.staff(id),
  reason text not null check (char_length(reason) between 5 and 500),
  changed_at timestamptz not null default now(),
  primary key (patient_id)
);

create table soft_dental.medical_histories (
  clinic_id uuid not null,
  patient_id uuid primary key,
  consultation_reason text not null,
  chronic_conditions text[] not null,
  chronic_condition_details text not null,
  current_medications text not null,
  dental_history text not null,
  blood_pressure text not null,
  weight_kg numeric(5,2),
  temperature_c numeric(4,1),
  updated_by uuid not null,
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (clinic_id, patient_id) references soft_dental.patients(clinic_id, id),
  foreign key (clinic_id, updated_by) references soft_dental.clinic_members(clinic_id, staff_id)
);

create table soft_dental.clinical_records (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  doctor_id uuid not null,
  appointment_id uuid references soft_dental.appointments(id),
  diagnosis text not null,
  clinical_notes text,
  patient_instructions text,
  outcome text,
  next_review_date date,
  status text not null check (status in ('draft','completed')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  unique (clinic_id, patient_id, id),
  foreign key (clinic_id, patient_id) references soft_dental.patients(clinic_id, id),
  foreign key (clinic_id, doctor_id) references soft_dental.clinic_members(clinic_id, staff_id),
  check ((status = 'completed') = (completed_at is not null))
);

create index clinical_records_patient_created on soft_dental.clinical_records(clinic_id, patient_id, created_at desc);
create unique index clinical_record_one_draft on soft_dental.clinical_records(clinic_id, patient_id)
  where appointment_id is null and status='draft';
create unique index clinical_record_one_per_appointment on soft_dental.clinical_records(appointment_id)
  where appointment_id is not null;

create table soft_dental.odontogram_entries (
  clinical_record_id uuid not null references soft_dental.clinical_records(id),
  tooth_number smallint not null check (tooth_number / 10 between 1 and 4 and tooth_number % 10 between 1 and 8),
  condition text not null check (condition in ('healthy','caries','resin','extraction')),
  primary key (clinical_record_id, tooth_number)
);

create table soft_dental.patient_allergies (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  allergen text not null check (char_length(allergen) between 2 and 120),
  reaction text,
  active boolean not null default true,
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (clinic_id, patient_id) references soft_dental.patients(clinic_id, id),
  foreign key (clinic_id, created_by) references soft_dental.clinic_members(clinic_id, staff_id)
);

create table soft_dental.treatment_plans (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  clinical_record_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (clinic_id, patient_id) references soft_dental.patients(clinic_id, id),
  foreign key (clinic_id, patient_id, clinical_record_id) references soft_dental.clinical_records(clinic_id, patient_id, id),
  foreign key (clinic_id, created_by) references soft_dental.clinic_members(clinic_id, staff_id)
);

create table soft_dental.treatment_plan_items (
  plan_id uuid not null references soft_dental.treatment_plans(id),
  service_id uuid not null references soft_dental.services(id),
  service_name text not null,
  unit_price numeric(12,2) not null check (unit_price >= 0),
  max_price numeric(12,2),
  primary key (plan_id, service_id),
  check (max_price is null or max_price >= unit_price)
);

create table soft_dental.clinical_files (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  clinical_record_id uuid,
  uploaded_by uuid not null,
  original_name text not null check (char_length(original_name) between 1 and 180),
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  category text not null check (category in ('pdf','xray')),
  body bytea not null,
  size_bytes integer generated always as (octet_length(body)) stored,
  created_at timestamptz not null default clock_timestamp(),
  check (size_bytes between 1 and 20971520),
  foreign key (clinic_id, patient_id) references soft_dental.patients(clinic_id, id),
  foreign key (clinic_id, patient_id, clinical_record_id) references soft_dental.clinical_records(clinic_id, patient_id, id),
  foreign key (clinic_id, uploaded_by) references soft_dental.clinic_members(clinic_id, staff_id)
);
create index clinical_files_patient_created on soft_dental.clinical_files(clinic_id, patient_id, created_at desc);

revoke all on soft_dental.patient_deactivations, soft_dental.medical_histories, soft_dental.clinical_records,
  soft_dental.odontogram_entries, soft_dental.patient_allergies, soft_dental.treatment_plans,
  soft_dental.treatment_plan_items, soft_dental.clinical_files from public;

grant select (patient_id, contact_phone) on soft_dental.appointments to soft_dental_api;
grant insert (patient_id) on soft_dental.appointments to soft_dental_api;
grant select, insert (clinic_id,full_name,birth_date,phone,whatsapp,email,sex,address,created_by),
  update (full_name,birth_date,phone,whatsapp,email,sex,address,active,updated_at)
  on soft_dental.patients to soft_dental_api;
grant insert on soft_dental.patient_deactivations to soft_dental_api;
grant select, insert, update on soft_dental.medical_histories, soft_dental.clinical_records to soft_dental_api;
grant select, insert, delete on soft_dental.odontogram_entries to soft_dental_api;
grant select, insert, update (active) on soft_dental.patient_allergies to soft_dental_api;
grant select, insert on soft_dental.treatment_plans, soft_dental.treatment_plan_items to soft_dental_api;
grant select, insert on soft_dental.clinical_files to soft_dental_api;

commit;
