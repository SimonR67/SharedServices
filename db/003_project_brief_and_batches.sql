-- SP V2 003: project brief fields, Copy Jason, HubSpot sync columns, Monday-Friday sending,
-- and the functions behind the "Review emails" panel (queue a batch, approve a batch).
-- The column part documents changes first applied by hand; every statement is safe to re-run.

alter table spv2.projects add column if not exists sectors text;
alter table spv2.projects add column if not exists countries text;
alter table spv2.projects add column if not exists firm_types text;
alter table spv2.projects add column if not exists firm_sizes text;
alter table spv2.projects add column if not exists offer_description text;
alter table spv2.projects add column if not exists offer_assets text;
alter table spv2.projects add column if not exists messaging_brief text;
alter table spv2.projects add column if not exists cc_jason boolean not null default false;
alter table spv2.projects add column if not exists research_status text;
alter table spv2.outbox add column if not exists cc_jason boolean not null default false;
alter table spv2.outbox add column if not exists hubspot_synced_at timestamptz;
alter table spv2.outbox add column if not exists hubspot_error text;
alter table spv2.contacts add column if not exists hubspot_contact_id text;
alter table spv2.organisations add column if not exists hubspot_company_id text;

-- Queue draft emails for a project. Uses the approved message variants in rotation, one contact
-- per firm, only verified addresses, never a firm or contact already emailed or queued.
create or replace function spv2.queue_batch(p_project bigint, p_limit int default 20)
returns int language plpgsql as $$
declare n int;
  -- placeholders built from character codes so tools that rewrite double braces cannot corrupt them
  ph_fn text := chr(123) || chr(123) || 'first_name' || chr(125) || chr(125);
  ph_co text := chr(123) || chr(123) || 'company' || chr(125) || chr(125);
begin
  if not spv2.is_user() then raise exception 'not allowed'; end if;
  if not exists (select 1 from spv2.message_variants where project_id = p_project and status = 'approved') then
    raise exception 'Choose at least one email variant to use first';
  end if;
  with vars as (
    select id, subject, body, row_number() over (order by id) - 1 as rn, count(*) over () as cnt
    from spv2.message_variants where project_id = p_project and status = 'approved'
  ),
  eligible as (
    select distinct on (c.organisation_id) c.id as contact_id, c.full_name, o.name as org_name
    from spv2.contacts c join spv2.organisations o on o.id = c.organisation_id
    where c.project_id = p_project and o.status = 'enriched' and c.email is not null
      and c.email_status in ('verified (ZeroBounce)', 'published on website (verified)')
      and c.status in ('new', 'verified') and coalesce(c.job_title, '') <> 'Generic address'
      and not spv2.is_suppressed(c.email)
      and not exists (
        select 1 from spv2.outbox x join spv2.contacts c2 on c2.id = x.contact_id
        where c2.organisation_id = c.organisation_id and x.kind = 'campaign' and x.status <> 'cancelled')
    order by c.organisation_id, c.id
  ),
  picked as (
    select e.*, row_number() over (order by e.contact_id) - 1 as k
    from (select * from eligible order by contact_id limit greatest(p_limit, 0)) e
  ),
  pr as (select send_from, coalesce(cc_jason, false) as cc from spv2.projects where id = p_project)
  insert into spv2.outbox (project_id, contact_id, kind, variant_id, subject, body, sender_mailbox, status, cc_jason)
  select p_project, pk.contact_id, 'campaign', v.id,
    replace(replace(v.subject, ph_fn, coalesce(nullif(split_part(pk.full_name, ' ', 1), ''), 'there')), ph_co, regexp_replace(pk.org_name, '\s+(limited|ltd\.?|llp|plc)\s*$', '', 'i')),
    replace(replace(v.body, ph_fn, coalesce(nullif(split_part(pk.full_name, ' ', 1), ''), 'there')), ph_co, regexp_replace(pk.org_name, '\s+(limited|ltd\.?|llp|plc)\s*$', '', 'i')),
    pr.send_from, 'draft', pr.cc
  from picked pk join vars v on v.rn = pk.k % v.cnt cross join pr;
  get diagnostics n = row_count;
  return n;
end $$;

-- Approve every draft email of a project so the sender may pick them up (subject to its throttle).
create or replace function spv2.approve_batch(p_project bigint)
returns int language plpgsql as $$
declare n int;
begin
  if not spv2.is_user() then raise exception 'not allowed'; end if;
  with a as (
    update spv2.outbox set status = 'approved', approved_by = coalesce(auth.jwt() ->> 'email', 'dashboard'), approved_at = now()
    where project_id = p_project and kind = 'campaign' and status = 'draft' returning contact_id
  ),
  c as (update spv2.contacts set status = 'approved' where id in (select contact_id from a) returning id)
  select count(*) into n from a;
  return n;
end $$;

grant execute on function spv2.queue_batch(bigint, int) to authenticated;
grant execute on function spv2.approve_batch(bigint) to authenticated;
