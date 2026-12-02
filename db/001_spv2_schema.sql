-- SP V2 (Papaya Shared Services research and email engine)
-- Separate schema from V1 (rmi). Nothing here reads or writes rmi.*.
-- Idempotent: safe to re-run.

create schema if not exists spv2;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- users
create table if not exists spv2.allowed_users (
  email text primary key,
  name text not null,
  mailbox text not null,              -- the Gmail mailbox this person sends from / is checked for replies
  active boolean not null default true
);

create or replace function spv2.is_user() returns boolean
language sql stable security definer set search_path = spv2, public as $$
  select exists (
    select 1 from spv2.allowed_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) and active
  );
$$;

-- ------------------------------------------------------------- projects
-- One project per research/campaign definition (e.g. "UK Accountancy Trial").
create table if not exists spv2.projects (
  id bigserial primary key,
  name text not null unique,
  status text not null default 'draft'
    check (status in ('draft','researching','ready','sending','paused','closed')),
  sector_definition text not null,          -- free-text brief entered on the front page
  criteria jsonb not null default '{}'::jsonb,  -- parsed: sic_codes, regions, size bands, exclusions, named_accounts
  batch_size int not null default 250 check (batch_size between 1 and 2000),
  small_practice_pct int not null default 80 check (small_practice_pct between 0 and 100),
  exclude_legal_forms text[] not null default array['sole_trader','partnership'],
  target_roles text[] not null default array['owner','managing partner','director','finance director'],
  messaging_brief text,                      -- free-text messaging direction entered on the front page
  owner_email text not null references spv2.allowed_users(email),
  hubspot_campaign_id text,
  hubspot_campaign_tag text,                 -- value written to the Campaign Source property
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Facts researched and verified from the messaging brief. Drafts may only cite rows with status 'verified'.
create table if not exists spv2.verified_facts (
  id bigserial primary key,
  project_id bigint not null references spv2.projects(id) on delete cascade,
  claim text not null,
  source_url text,
  source_title text,
  status text not null default 'unverified' check (status in ('unverified','verified','rejected')),
  note text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------- organisations
create table if not exists spv2.organisations (
  id bigserial primary key,
  project_id bigint not null references spv2.projects(id) on delete cascade,
  name text not null,
  domain text,
  companies_house_no text,
  legal_form text,                          -- ltd, llp, plc, partnership, sole_trader, unknown
  sic_codes text[],
  employee_band text,
  size_tier text check (size_tier in ('small','mid','large','named')),
  region text,
  hubspot_company_id text,
  status text not null default 'found'
    check (status in ('found','enriched','excluded','queued','contacted','replied','closed')),
  excluded_reason text,
  created_at timestamptz not null default now()
);
create unique index if not exists org_proj_ch_uq on spv2.organisations (project_id, companies_house_no) where companies_house_no is not null;
create unique index if not exists org_proj_domain_uq on spv2.organisations (project_id, lower(domain)) where domain is not null;

-- ------------------------------------------------------------- contacts
create table if not exists spv2.contacts (
  id bigserial primary key,
  organisation_id bigint not null references spv2.organisations(id) on delete cascade,
  project_id bigint not null references spv2.projects(id) on delete cascade,
  full_name text,
  email text,
  email_status text,                        -- verified, likely, unverified, invalid
  job_title text,
  owner_email text references spv2.allowed_users(email),  -- whose mailbox sends to and monitors this contact
  status text not null default 'new'
    check (status in ('new','verified','approved','sent','replied_positive','replied_neutral','followup_drafted','followup_sent','closed')),
  hubspot_contact_id text,
  last_emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists contact_proj_email_uq on spv2.contacts (project_id, lower(email)) where email is not null;

-- ---------------------------------------------------------- suppression
-- Minimal never-contact record. Survives purge_contact so a later research batch cannot re-add the person.
create table if not exists spv2.suppression (
  email_hash text primary key,              -- sha256 of lower(trim(email))
  domain text,
  reason text not null check (reason in ('bounce','rejected','unsubscribe','not_interested','complaint','manual')),
  added_at timestamptz not null default now()
);

create or replace function spv2.email_hash(e text) returns text
language sql immutable as $$ select encode(extensions.digest(lower(trim(e)), 'sha256'), 'hex'); $$;

create or replace function spv2.is_suppressed(e text) returns boolean
language sql stable as $$ select exists (select 1 from spv2.suppression where email_hash = spv2.email_hash(e)); $$;

-- Suppress, then delete the contact and everything personal attached to it.
create or replace function spv2.purge_contact(p_contact_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = spv2, public as $$
declare v_email text;
begin
  select email into v_email from spv2.contacts where id = p_contact_id;
  if v_email is not null then
    insert into spv2.suppression (email_hash, domain, reason)
    values (spv2.email_hash(v_email), split_part(lower(v_email), '@', 2), p_reason)
    on conflict (email_hash) do nothing;
  end if;
  delete from spv2.contacts where id = p_contact_id;   -- cascades to outbox, responses, followup drafts
end $$;

-- -------------------------------------------------------- message variants
create table if not exists spv2.message_variants (
  id bigserial primary key,
  project_id bigint not null references spv2.projects(id) on delete cascade,
  name text not null,
  subject text not null,
  body text not null,                       -- merge fields: {{first_name}}, {{company}}
  status text not null default 'draft' check (status in ('draft','approved','retired')),
  created_at timestamptz not null default now(),
  unique (project_id, name)
);

-- ---------------------------------------------------------------- outbox
create table if not exists spv2.outbox (
  id bigserial primary key,
  project_id bigint not null references spv2.projects(id) on delete cascade,
  contact_id bigint not null references spv2.contacts(id) on delete cascade,
  kind text not null default 'campaign' check (kind in ('campaign','followup')),
  variant_id bigint references spv2.message_variants(id),
  subject text not null,
  body text not null,
  sender_mailbox text not null,
  status text not null default 'draft'
    check (status in ('draft','approved','sending','sent','failed','cancelled')),
  approved_by text,
  approved_at timestamptz,
  sent_at timestamptz,
  gmail_message_id text,
  gmail_thread_id text,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists outbox_send_idx on spv2.outbox (sender_mailbox, status, approved_at);

-- Per-mailbox throttle. Conservative defaults for a new domain; raise deliberately.
create table if not exists spv2.sender_settings (
  mailbox text primary key,
  daily_cap int not null default 20,
  hourly_cap int not null default 6,
  min_gap_seconds int not null default 150,
  max_gap_seconds int not null default 420,
  send_days int[] not null default array[2,3,4],        -- ISO weekdays, Tue-Thu
  window_start time not null default '09:30',
  window_end time not null default '16:00',
  paused boolean not null default false,
  pause_reason text,
  bounce_pause_rate numeric not null default 0.02,      -- auto-pause if bounce rate over last 100 sends exceeds this
  ramp_start_date date,                                 -- caps ramp up from this date (see ARCHITECTURE.md)
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------- responses
create table if not exists spv2.responses (
  id bigserial primary key,
  contact_id bigint references spv2.contacts(id) on delete cascade,
  project_id bigint references spv2.projects(id) on delete cascade,
  mailbox text not null,
  gmail_message_id text unique,
  thread_id text,
  from_email text,
  subject text,
  snippet text,
  received_at timestamptz,
  classification text check (classification in ('positive','neutral','out_of_office','bounce','unsubscribe','not_interested','other')),
  handled boolean not null default false,
  seen boolean not null default false,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------- follow-ups and style
create table if not exists spv2.style_profiles (
  owner_email text primary key references spv2.allowed_users(email),
  profile text,                             -- how this person writes, built from their sent mail
  samples_count int default 0,
  updated_at timestamptz not null default now()
);

create table if not exists spv2.followup_drafts (
  id bigserial primary key,
  contact_id bigint not null references spv2.contacts(id) on delete cascade,
  response_id bigint references spv2.responses(id) on delete set null,
  owner_email text not null references spv2.allowed_users(email),
  research jsonb,                           -- focused research on the person and company, with sources
  body_ai text,                             -- first AI draft
  subject text,
  body text,                                -- humanised draft shown for editing
  status text not null default 'draft' check (status in ('draft','approved','sent','discarded')),
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ RLS
-- Signed-in allowed users can read everything and edit what the dashboard edits.
-- All automation runs from n8n with the database role, which bypasses RLS.
do $$
declare t text;
begin
  foreach t in array array['allowed_users','projects','verified_facts','organisations','contacts','suppression',
    'message_variants','outbox','sender_settings','responses','style_profiles','followup_drafts'] loop
    execute format('alter table spv2.%I enable row level security', t);
    execute format('drop policy if exists %I on spv2.%I', t || '_rw', t);
    execute format('create policy %I on spv2.%I for all to authenticated using (spv2.is_user()) with check (spv2.is_user())', t || '_rw', t);
  end loop;
end $$;

grant usage on schema spv2 to authenticated;
grant select, insert, update, delete on all tables in schema spv2 to authenticated;
grant usage, select on all sequences in schema spv2 to authenticated;
grant execute on function spv2.purge_contact(bigint, text) to authenticated;

-- Seed users for development. These use the SoftPapaya addresses until the papaya-services.com
-- Workspace exists; a later migration swaps them. Sending is paused so no campaign mail can leave
-- these mailboxes while the engine is being built.
insert into spv2.allowed_users (email, name, mailbox) values
  ('simon.r@softpapaya.com', 'Simon', 'simon.r@softpapaya.com'),
  ('jason.h@softpapaya.com', 'Jason', 'jason.h@softpapaya.com')
on conflict (email) do nothing;

insert into spv2.sender_settings (mailbox, paused, pause_reason) values
  ('simon.r@softpapaya.com', true, 'development: campaign sending disabled'),
  ('jason.h@softpapaya.com', true, 'development: campaign sending disabled')
on conflict (mailbox) do nothing;
