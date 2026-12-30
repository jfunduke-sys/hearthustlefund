-- Optional organizer memo shown on a double ticket while its outside guest awaits approval.
alter table public.event_pass_settings
  add column if not exists double_memo text;

alter table public.event_pass_settings drop constraint if exists event_pass_settings_double_memo_length;
alter table public.event_pass_settings add constraint event_pass_settings_double_memo_length
  check (double_memo is null or char_length(double_memo) <= 500);

comment on column public.event_pass_settings.double_memo is
  'Organizer note shown on double tickets while an outside guest is pending approval.';
