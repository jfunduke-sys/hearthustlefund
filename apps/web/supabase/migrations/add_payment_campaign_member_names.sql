-- Co-organizer first/last name captured when they accept a campaign invite.

alter table public.payment_campaign_members
  add column if not exists first_name text,
  add column if not exists last_name text;

comment on column public.payment_campaign_members.first_name is
  'Given name entered when accepting the campaign co-organizer invite.';
comment on column public.payment_campaign_members.last_name is
  'Family name entered when accepting the campaign co-organizer invite.';
