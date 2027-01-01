-- Install in axial-dev as the owner, after 001_core.sql.
begin;

create table soft_dental.appointment_reminders (
  appointment_id uuid not null references soft_dental.appointments(id),
  original_start timestamptz not null,
  token uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '2 days',
  sent_at timestamptz,
  used_at timestamptz,
  primary key (appointment_id, original_start)
);

-- Grid and availability use local clinic dates, not browser offsets.
create function soft_dental.open_slots(clinic uuid, first_day date, last_day date, minutes integer)
returns table (day date, start_at timestamptz)
language sql stable
set search_path = pg_catalog
as $$
  select first_day + d.n,
         (first_day + d.n + s.n * interval '1 minute') at time zone c.timezone
  from soft_dental.clinics c
  cross join generate_series(0, least(last_day - first_day, 41)) d(n)
  join soft_dental.clinic_hours h on h.clinic_id = c.id
    and h.iso_weekday = extract(isodow from first_day + d.n)
  cross join lateral generate_series(h.opens_minute, h.closes_minute - minutes, 30) s(n)
  where c.id = clinic and minutes between 5 and 480
$$;

revoke all on function soft_dental.open_slots(uuid, date, date, integer) from public;
grant execute on function soft_dental.open_slots(uuid, date, date, integer) to soft_dental_api;
grant select (id) on soft_dental.clinics to soft_dental_api;
grant select (id, auth_issuer, auth_subject) on soft_dental.staff to soft_dental_api;
grant select on soft_dental.clinic_members, soft_dental.clinic_hours, soft_dental.clinic_closures to soft_dental_api;
grant select (id, clinic_id, contact_name, contact_email, starts_at, ends_at, status)
  on soft_dental.appointments to soft_dental_api;
grant insert (clinic_id, contact_name, contact_email, starts_at, ends_at, status, created_by)
  on soft_dental.appointments to soft_dental_api;
grant update (starts_at, ends_at) on soft_dental.appointments to soft_dental_api;
grant select, insert, update (sent_at, used_at) on soft_dental.appointment_reminders to soft_dental_api;

commit;
