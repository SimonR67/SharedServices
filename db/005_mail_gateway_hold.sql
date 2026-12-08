-- Hold contacts whose mail goes through Mimecast (gateway has been rejecting our email, 554)
alter table spv2.contacts
  add column if not exists hold_reason text,
  add column if not exists mail_gateway text,
  add column if not exists gateway_checked_at timestamptz;
-- hold_reason is set to 'mimecast' by the sender's send-time check and by the daily sweep
-- (SP V2 throttled sender workflow). The claim query skips contacts with a hold_reason.
