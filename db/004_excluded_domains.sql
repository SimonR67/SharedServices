-- Domains not to target (existing customers, people to approach by hand), per project.
alter table spv2.projects add column if not exists excluded_domains text;

-- Marks matching firms as excluded and cancels any unsent email to them.
-- A listed domain also covers its subdomains. Entries may be domains, urls or email addresses.
create or replace function spv2.apply_domain_exclusions(p_project bigint)
returns int language plpgsql as $$
declare n int;
begin
  with doms as (
    select distinct d from (
      select lower(regexp_replace(regexp_replace(regexp_replace(regexp_replace(trim(x), '^.*@', ''), '^https?://', ''), '^www[.]', ''), '/.*$', '')) as d
      from regexp_split_to_table(coalesce((select excluded_domains from spv2.projects where id = p_project), ''), '[[:space:],;]+') as x
    ) t where d <> '' and position('.' in d) > 0
  ),
  ex as (
    select o.id from spv2.organisations o join doms on (lower(o.domain) = doms.d or lower(o.domain) like '%.' || doms.d)
    where o.project_id = p_project and o.status in ('found', 'enriched', 'queued')
  ),
  c as (
    update spv2.outbox set status = 'cancelled', error = 'On the do-not-target list'
    where kind = 'campaign' and status in ('draft', 'approved')
      and contact_id in (select id from spv2.contacts where organisation_id in (select id from ex))
    returning id
  ),
  k as (
    update spv2.contacts set status = 'closed'
    where organisation_id in (select id from ex) and status in ('new', 'verified', 'approved')
    returning id
  ),
  u as (
    update spv2.organisations set status = 'excluded', excluded_reason = 'On the do-not-target list'
    where id in (select id from ex) returning id
  )
  select count(*) into n from u;
  return n;
end $$;

create or replace function spv2.trg_apply_exclusions() returns trigger language plpgsql as $$
begin
  perform spv2.apply_domain_exclusions(new.id);
  return new;
end $$;

drop trigger if exists projects_apply_exclusions on spv2.projects;
create trigger projects_apply_exclusions after insert or update of excluded_domains on spv2.projects
  for each row execute function spv2.trg_apply_exclusions();

grant execute on function spv2.apply_domain_exclusions(bigint) to authenticated;
