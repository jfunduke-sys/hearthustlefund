-- Complimentary event tickets on priced events.
-- Run in the Supabase SQL editor on existing projects.

alter table public.payment_campaign_participants
  add column if not exists complimentary boolean not null default false;

comment on column public.payment_campaign_participants.complimentary is
  'True when an organizer issued a free admit on an event that otherwise has a ticket price.';

create index if not exists idx_payment_campaign_participants_email
  on public.payment_campaign_participants (lower(email))
  where email is not null;
