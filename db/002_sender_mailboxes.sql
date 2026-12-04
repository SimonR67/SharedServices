-- Sending mailbox per project, mailbox "connected" flag, and outbox attempt timestamp.
alter table spv2.projects add column if not exists send_from text not null default 'simon.r@softpapaya.com'
  check (send_from in ('simon.r@softpapaya.com','simon.r@protem.solutions','simon.r@papaya-services.com'));
alter table spv2.outbox add column if not exists attempted_at timestamptz;
alter table spv2.sender_settings add column if not exists connected boolean not null default false;
alter table spv2.sender_settings add column if not exists status_note text;

insert into spv2.sender_settings (mailbox, paused, pause_reason, connected, status_note) values
  ('simon.r@protem.solutions', true, 'mailbox not set up yet', false, 'not working: Gmail connection not set up'),
  ('simon.r@papaya-services.com', true, 'mailbox not set up yet', false, 'not working: domain and Google Workspace mailbox not set up')
on conflict (mailbox) do update set connected = false, paused = true, status_note = excluded.status_note;
update spv2.sender_settings set connected = true, status_note = 'working' where mailbox = 'simon.r@softpapaya.com';

-- A project can only be saved against a mailbox that is marked connected.
create or replace function spv2.check_send_from() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from spv2.sender_settings where mailbox = new.send_from and connected) then
    raise exception 'Mailbox % is not working yet, choose a working mailbox.', new.send_from using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists projects_check_send_from on spv2.projects;
create trigger projects_check_send_from before insert or update of send_from on spv2.projects
  for each row execute function spv2.check_send_from();

-- To bring a mailbox live later: set connected = true, paused = false (and ramp_start_date) on its sender_settings row.
