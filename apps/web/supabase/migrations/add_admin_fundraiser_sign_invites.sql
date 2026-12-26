-- SuperAdmin can start a fundraiser for an active organization.
-- The organizer, not SuperAdmin, e-signs the Fundraiser Agreement.

create table if not exists public.admin_fundraiser_sign_invites (
  id uuid primary key default gen_random_uuid(),
  token text unique not null,
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  school_name text not null,
  school_district text not null,
  school_street text not null,
  school_city text not null,
  school_state text not null,
  school_zip text not null,
  sport_club_activity text not null,
  admin_first_name text not null,
  admin_last_name text not null,
  admin_email text not null,
  admin_phone text not null,
  estimated_athletes integer not null,
  estimated_goal numeric(12, 2) not null,
  wants_campaign_groups boolean not null default false,
  fundraiser_start_date date not null,
  fundraiser_end_date date not null,
  kickoff_setup_preference text not null default 'self_run',
  notes text,
  status text not null default 'pending' check (status in ('pending', 'signed', 'cancelled')),
  school_request_id uuid references public.school_requests (id),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  signed_at timestamptz
);

create index if not exists idx_admin_fundraiser_sign_invites_account
  on public.admin_fundraiser_sign_invites (payment_account_id, created_at desc);

create index if not exists idx_admin_fundraiser_sign_invites_token
  on public.admin_fundraiser_sign_invites (token);

alter table public.admin_fundraiser_sign_invites enable row level security;
revoke all on table public.admin_fundraiser_sign_invites from anon, authenticated;
grant select, insert, update, delete on table public.admin_fundraiser_sign_invites to service_role;
