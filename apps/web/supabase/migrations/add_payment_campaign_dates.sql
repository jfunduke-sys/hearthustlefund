-- Optional start/end dates for payment campaigns (Central calendar days).
-- Start: collecting from that date (12:01am Central). End: closes after that day (11:59pm Central).

alter table public.payment_campaigns
  add column if not exists start_date date,
  add column if not exists end_date date;

comment on column public.payment_campaigns.start_date is
  'Optional. Collection opens 12:01am America/Chicago on this date.';
comment on column public.payment_campaigns.end_date is
  'Optional. Collection closes 11:59pm America/Chicago on this date (auto-close after).';
