-- Only one organizer device can hold the Beat Flash microphone at a time.

alter table public.light_show_sessions
  add column if not exists beat_listener_user_id uuid references auth.users (id) on delete set null,
  add column if not exists beat_listener_device_id text,
  add column if not exists beat_listener_name text,
  add column if not exists beat_listener_role text,
  add column if not exists beat_listener_heartbeat_at timestamptz;

comment on column public.light_show_sessions.beat_listener_user_id is
  'Organizer currently using this device as the Beat Flash microphone.';
comment on column public.light_show_sessions.beat_listener_device_id is
  'Browser device id holding the Beat Flash microphone lock.';
