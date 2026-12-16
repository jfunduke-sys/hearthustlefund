-- School / organization logo on the payment account (shown on organizer dashboard).

alter table public.payment_accounts
  add column if not exists organization_logo_url text;

comment on column public.payment_accounts.organization_logo_url is
  'Optional public URL (Supabase logos bucket) for the school/organization mark on the organizer dashboard.';
