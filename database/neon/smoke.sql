-- Run after 001_core.sql as the migration owner in axial-dev. Rolls back test data.
begin;

do $$
declare
  clinic uuid := '00000000-0000-0000-0000-000000000001';
  other_clinic uuid;
  other_patient uuid;
  first_appointment uuid;
begin
  insert into soft_dental.clinics (name, timezone)
  values ('Clínica de prueba', 'UTC') returning id into other_clinic;

  insert into soft_dental.patients (clinic_id, full_name, phone)
  values (other_clinic, 'Paciente ficticio', '5550000000') returning id into other_patient;

  insert into soft_dental.appointments (clinic_id, contact_name, starts_at, ends_at)
  values (clinic, 'Paciente ficticio A', '2099-01-12 10:00+00', '2099-01-12 11:00+00')
  returning id into first_appointment;

  insert into soft_dental.appointments (clinic_id, contact_name, starts_at, ends_at)
  values (clinic, 'Paciente ficticio B', '2099-01-12 11:00+00', '2099-01-12 12:00+00');

  begin
    insert into soft_dental.appointments (clinic_id, contact_name, starts_at, ends_at)
    values (clinic, 'Traslape de prueba', '2099-01-12 10:30+00', '2099-01-12 11:00+00');
    raise exception 'La base permitió un traslape';
  exception when exclusion_violation then
    null;
  end;

  begin
    insert into soft_dental.appointments (clinic_id, patient_id, starts_at, ends_at)
    values (clinic, other_patient, '2099-01-12 14:00+00', '2099-01-12 15:00+00');
    raise exception 'La base permitió vincular a un paciente de otra clínica';
  exception when foreign_key_violation then
    null;
  end;

  update soft_dental.appointments set status = 'cancelled' where id = first_appointment;

  insert into soft_dental.appointments (clinic_id, contact_name, starts_at, ends_at)
  values (clinic, 'Paciente ficticio C', '2099-01-12 10:00+00', '2099-01-12 11:00+00');
end;
$$;

rollback;
