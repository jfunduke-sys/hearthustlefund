-- Event date is required for new events. Start and finish times are optional.
-- Times are America/Chicago. Sales stay open until the event is closed.

alter table public.payment_campaigns
  add column if not exists event_date date,
  add column if not exists event_start_time time,
  add column if not exists event_finish_time time;

comment on column public.payment_campaigns.event_date is
  'Required for events. Calendar date of the event in America/Chicago.';
comment on column public.payment_campaigns.event_start_time is
  'Optional. Event becomes Active at this Central time on event_date.';
comment on column public.payment_campaigns.event_finish_time is
  'Optional. Event auto-closes after this Central time on event_date. If blank, auto-closes after 11:59pm Central on event_date.';

-- Existing events: use start_date when present, otherwise the created date in Central.
update public.payment_campaigns
set event_date = coalesce(
  start_date,
  (timezone('America/Chicago', created_at))::date
)
where kind = 'event'
  and event_date is null;
