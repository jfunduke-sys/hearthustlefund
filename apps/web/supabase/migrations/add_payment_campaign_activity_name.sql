-- Optional team / club / activity label on a payment campaign (separate from campaign title).
-- Example: campaign "Spring uniforms" for activity "Varsity Soccer".

alter table public.payment_campaigns
  add column if not exists activity_name text;

comment on column public.payment_campaigns.activity_name is
  'Optional team, club, or activity name for this campaign (separate from title).';
