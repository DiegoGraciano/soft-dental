-- Apply once after 004_clinical.sql in the target Neon branch.
-- Additional identities keep the same staff ID and preserve historical attribution.
begin;

create table soft_dental.staff_identities (
  issuer text not null check (char_length(btrim(issuer)) between 8 and 512),
  subject text not null check (char_length(btrim(subject)) between 1 and 255),
  staff_id uuid not null references soft_dental.staff(id),
  created_at timestamptz not null default now(),
  primary key (issuer, subject),
  unique (staff_id, issuer)
);

revoke all on soft_dental.staff_identities from public;
grant select (issuer, subject, staff_id) on soft_dental.staff_identities to soft_dental_api;

commit;
