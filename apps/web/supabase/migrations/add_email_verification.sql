-- One-time email codes and the per-event "Require verified email" setting.
-- Verified status lives in auth app_metadata.verified_email, which users cannot edit.

alter table public.payment_campaign_participants
  add column if not exists complimentary boolean not null default false;

-- Null follows the default: on for free events with a ticket limit.
alter table public.payment_campaigns
  add column if not exists require_verified_email boolean;

create table if not exists public.email_verification_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  purpose text not null,
  code_hash text not null,
  ip_hash text not null,
  attempts integer not null default 0,
  used_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_email_verification_codes_email on public.email_verification_codes (email, created_at desc);
create index if not exists idx_email_verification_codes_ip on public.email_verification_codes (ip_hash, created_at desc);
alter table public.email_verification_codes enable row level security;
revoke all on table public.email_verification_codes from anon, authenticated;
grant select, insert, update, delete on table public.email_verification_codes to service_role;

-- Spends one guess atomically, so parallel guesses cannot exceed the limit.
create or replace function public.use_email_code_attempt(p_id uuid, p_max integer)
returns text
language sql
set search_path = public
as $$
  update public.email_verification_codes
    set attempts = attempts + 1
    where id = p_id and used_at is null and expires_at > now() and attempts < p_max
    returning code_hash;
$$;

create or replace function public.find_auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from auth.users where lower(email) = lower(p_email) and deleted_at is null limit 1;
$$;

revoke all on function public.use_email_code_attempt(uuid, integer) from public, anon, authenticated;
revoke all on function public.find_auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.use_email_code_attempt(uuid, integer) to service_role;
grant execute on function public.find_auth_user_id_by_email(text) to service_role;

notify pgrst, 'reload schema';
