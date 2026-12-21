-- Preloaded intro song beat map. Audio is analyzed on the organizer device.
-- Only the beat map and a short match envelope are stored.

alter table public.light_show_sessions
  add column if not exists intro_file_name text,
  add column if not exists intro_duration_ms integer,
  add column if not exists intro_bpm numeric,
  add column if not exists intro_beat_times_ms jsonb,
  add column if not exists intro_match_envelope jsonb,
  add column if not exists intro_active boolean not null default false;

alter table public.light_show_sessions
  drop constraint if exists light_show_sessions_status_check;

alter table public.light_show_sessions
  add constraint light_show_sessions_status_check
  check (status in ('idle', 'armed', 'running', 'paused', 'blackout', 'ended'));

comment on column public.light_show_sessions.intro_beat_times_ms is
  'Beat times in milliseconds from the start of the uploaded intro song.';
comment on column public.light_show_sessions.intro_match_envelope is
  'Short loudness envelope used to hear when the intro song starts.';
comment on column public.light_show_sessions.intro_active is
  'True while an armed or running show is following the uploaded intro beat map.';
