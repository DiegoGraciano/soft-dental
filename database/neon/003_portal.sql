-- Apply once in axial-dev after 002_agenda.sql.
begin;

create table soft_dental.public_site (
  clinic_id uuid primary key references soft_dental.clinics(id),
  content jsonb not null default '{}' check (jsonb_typeof(content) = 'object'),
  revision integer not null default 0,
  published_at timestamptz
);

insert into soft_dental.public_site (clinic_id)
values ('00000000-0000-0000-0000-000000000001');

alter table soft_dental.clinic_closures add column panel_day date;
create unique index clinic_closures_panel_day on soft_dental.clinic_closures(clinic_id, panel_day);
alter table soft_dental.services add column public_order integer not null default 0;

create table soft_dental.public_booking_throttle (
  clinic_id uuid primary key references soft_dental.clinics(id),
  window_start timestamptz not null,
  requests integer not null check (requests between 1 and 12)
);

create table soft_dental.agenda_status_history (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references soft_dental.appointments(id),
  changed_by uuid not null references soft_dental.staff(id),
  previous_status soft_dental.appointment_status not null,
  next_status soft_dental.appointment_status not null,
  reason text,
  changed_at timestamptz not null default now(),
  check (next_status <> 'cancelled' or char_length(btrim(coalesce(reason, ''))) between 3 and 300)
);

revoke all on soft_dental.public_site, soft_dental.public_booking_throttle, soft_dental.agenda_status_history from public;
grant select, update (content, revision, published_at) on soft_dental.public_site to soft_dental_api;
grant insert, delete on soft_dental.clinic_hours, soft_dental.clinic_closures to soft_dental_api;
grant select on soft_dental.services to soft_dental_api;
grant insert (clinic_id, name, description, category, min_price, max_price, duration_minutes, active, public_order),
  update (name, description, category, min_price, max_price, duration_minutes, active, public_order)
  on soft_dental.services to soft_dental_api;
grant insert (service_id, contact_phone, notes, source) on soft_dental.appointments to soft_dental_api;
grant select (source, service_id) on soft_dental.appointments to soft_dental_api;
grant update (status) on soft_dental.appointments to soft_dental_api;
grant insert (appointment_id,changed_by,previous_status,next_status,reason)
  on soft_dental.agenda_status_history to soft_dental_api;
grant select, insert, update on soft_dental.public_booking_throttle to soft_dental_api;

commit;
