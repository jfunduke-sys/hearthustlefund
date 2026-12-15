-- Payment campaigns: by default the payer covers the Electronic Payment Fee
-- (fee is added on top at checkout). Organizers can opt to deduct it from the amount due.
alter table public.payment_campaigns
  add column if not exists payer_covers_epf boolean not null default true;

comment on column public.payment_campaigns.payer_covers_epf is
  'When true (default), Electronic Payment Fee is added on top at checkout. When false, fee is deducted from the amount due.';
