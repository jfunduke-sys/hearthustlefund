-- Participant account profile: name, optional photo, and email-copy preference.
-- Email copies default off. Photos live in the participant-avatars bucket.

create table if not exists public.participant_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  first_name text,
  last_name text,
  avatar_url text,
  email_copies_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.participant_profiles is
  'Signed-in participant account details for the mobile app.';
comment on column public.participant_profiles.email_copies_enabled is
  'When true, send optional copies of payments, event signups, tickets, and fundraiser links. Default off.';

alter table public.participant_profiles enable row level security;

drop policy if exists "Participants read own profile" on public.participant_profiles;
create policy "Participants read own profile"
  on public.participant_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Participants insert own profile" on public.participant_profiles;
create policy "Participants insert own profile"
  on public.participant_profiles for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Participants update own profile" on public.participant_profiles;
create policy "Participants update own profile"
  on public.participant_profiles for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on table public.participant_profiles to authenticated;
grant select, insert, update, delete on table public.participant_profiles to service_role;

insert into storage.buckets (id, name, public)
values ('participant-avatars', 'participant-avatars', true)
on conflict (id) do update set public = true;

drop policy if exists "Public read participant avatars" on storage.objects;
create policy "Public read participant avatars"
  on storage.objects for select
  to public
  using (bucket_id = 'participant-avatars');

drop policy if exists "Participants upload own avatar" on storage.objects;
create policy "Participants upload own avatar"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'participant-avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "Participants update own avatar" on storage.objects;
create policy "Participants update own avatar"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'participant-avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'participant-avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "Participants delete own avatar" on storage.objects;
create policy "Participants delete own avatar"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'participant-avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
