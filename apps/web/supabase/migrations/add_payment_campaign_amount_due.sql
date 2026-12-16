-- Preset amount each student/participant owes when they join a payment campaign.
-- Personal join pay links use this amount; single (admin-created) pay links stay free-form.

alter table public.payment_campaigns
  add column if not exists amount_due numeric(12, 2);

comment on column public.payment_campaigns.amount_due is
  'Fixed dollar amount due per student who joins via the campaign join link.';
