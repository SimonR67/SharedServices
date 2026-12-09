-- Requests to find more firms, created from the dashboard (Research page, "Find more firms")
create table if not exists spv2.find_requests (
  id bigserial primary key,
  project_id bigint not null references spv2.projects(id) on delete cascade,
  requested_by text,
  requested_at timestamptz not null default now(),
  status text not null default 'requested' check (status in ('requested','running','done','failed')),
  target_new int not null default 30 check (target_new between 5 and 40),
  focus text, regions text, job_titles text, avoid text,
  started_at timestamptz, finished_at timestamptz,
  firms_checked int, firms_usable int, note text
);
alter table spv2.find_requests enable row level security;
drop policy if exists find_requests_rw on spv2.find_requests;
create policy find_requests_rw on spv2.find_requests for all to authenticated using (spv2.is_user()) with check (spv2.is_user());
grant select, insert, update, delete on spv2.find_requests to authenticated;
grant usage, select on sequence spv2.find_requests_id_seq to authenticated;
