-- Optional org/campaign logo shown on pay links and flyers.
alter table public.payment_campaigns
  add column if not exists logo_url text;

comment on column public.payment_campaigns.logo_url is
  'Optional public URL (Supabase logos bucket) for campaign branding on pay pages.';
  