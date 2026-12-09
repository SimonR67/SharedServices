-- Apollo email finding (verify workflow, Apollo branches)
alter table spv2.contacts add column if not exists apollo_checked_at timestamptz;
alter table spv2.contacts add column if not exists apollo_result text;
alter table spv2.contacts add column if not exists email_source text;
alter table spv2.organisations add column if not exists apollo_checked_at timestamptz;
