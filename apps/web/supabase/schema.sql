-- Heart & Hustle Fundraising — run in Supabase SQL editor (order preserved)

create extension if not exists "pgcrypto";

-- 1. school_requests (no FKs to other app tables)
create table if not exists public.school_requests (
  id uuid primary key default gen_random_uuid(),
  school_name text not null,
  school_district text not null,
  school_street text not null default '',
  school_city text not null default '',
  school_state text not null default '',
  school_zip text not null default '',
  school_address text not null,
  sport_club_activity text not null default '',
  admin_name text not null,
  admin_first_name text not null default '',
  admin_last_name text not null default '',
  admin_email text not null,
  admin_phone text not null,
  estimated_athletes int,
  -- Good-faith estimated fundraising goal (total gross $) from intake; seeds the
  -- organization agreement's estimated_target_gross (225 ILCS 460/7(b) budget).
  estimated_goal numeric(12, 2),
  fundraiser_start_date date,
  fundraiser_end_date date,
  -- Intake: virtual_setup | self_run (legacy: hh_rep_in_person)
  kickoff_setup_preference text,
  paperwork_sent boolean default false,
  paperwork_returned boolean default false,
  status text default 'pending',
  notes text,
  fundraiser_terms_version text,
  fundraiser_terms_acknowledged_at timestamptz,
  fsa_intake_version text,
  fsa_intake_acknowledged_at timestamptz,
  fee_model text not null default 'keep_100',
  created_at timestamptz default now()
);

-- 2. fundraiser_codes (assigned_to_email = coach who administers the fundraiser; required)
create table if not exists public.fundraiser_codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  created_by uuid references auth.users (id),
  assigned_to_email text not null,
  school_request_id uuid references public.school_requests (id),
  used boolean default false,
  used_at timestamptz,
  used_by uuid references auth.users (id),
  expires_at timestamptz,
  created_at timestamptz default now()
);

-- 3. fundraisers
create table if not exists public.fundraisers (
  id uuid primary key default gen_random_uuid(),
  code_used text references public.fundraiser_codes (code),
  coach_id uuid references auth.users (id),
  school_name text not null,
  team_name text not null,
  total_goal numeric(10, 2) not null,
  goal_per_athlete numeric(10, 2),
  expected_participants int,
  school_logo_url text,
  team_logo_url text,
  start_date date not null,
  end_date date not null,
  status text default 'active',
  unique_slug text unique not null,
  join_code text,
  admin_compliance_notes text,
  closed_at timestamptz,
  participant_access_revoked_at timestamptz,
  donor_page_about text,
  created_at timestamptz default now()
);

alter table public.fundraisers add column if not exists join_code text;
alter table public.fundraisers
  add column if not exists fee_model text not null default 'keep_100';
alter table public.fundraisers
  add column if not exists participant_access_revoked_at timestamptz;
create unique index if not exists fundraisers_join_code_uq
  on public.fundraisers (join_code)
  where join_code is not null;

-- 4. athletes
create table if not exists public.athletes (
  id uuid primary key default gen_random_uuid(),
  fundraiser_id uuid references public.fundraisers (id) on delete cascade,
  user_id uuid references auth.users (id),
  full_name text not null,
  team_name text not null,
  jersey_number text,
  personal_goal numeric(10, 2),
  show_on_team_roster boolean not null default true,
  unique_link_token text unique not null default gen_random_uuid()::text,
  created_at timestamptz default now()
);

-- 5. donations (donor_phone optional — match to athlete_contacts in webhook)
create table if not exists public.donations (
  id uuid primary key default gen_random_uuid(),
  fundraiser_id uuid references public.fundraisers (id) on delete cascade,
  athlete_id uuid references public.athletes (id) on delete cascade,
  stripe_payment_id text unique not null,
  -- Stripe processing fee in cents (balance_transaction.fee); backfilled for legacy rows when viewed in admin.
  stripe_fee_cents integer,
  amount numeric(10, 2) not null,
  donor_name text,
  donor_email text,
  donor_phone text,
  anonymous boolean default false,
  created_at timestamptz default now()
);

alter table public.donations
  add column if not exists fee_model text,
  add column if not exists stated_donation_amount numeric(10, 2),
  add column if not exists electronic_payment_fee_amount numeric(10, 2),
  add column if not exists fee_payment_mode text,
  add column if not exists hh_support_amount numeric(10, 2),
  add column if not exists total_charged_amount numeric(10, 2),
  add column if not exists checkout_payment_method text;

-- 6. athlete_contacts — only selected contacts are stored server-side (dedupe per athlete via phone_normalized)
create table if not exists public.athlete_contacts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid references public.athletes (id) on delete cascade,
  contact_name text,
  phone_number text not null,
  phone_normalized text not null,
  texted_at timestamptz,
  donated boolean default false,
  created_at timestamptz default now(),
  unique (athlete_id, phone_normalized)
);

create or replace function public.athlete_contacts_set_normalized()
returns trigger
language plpgsql
as $$
begin
  new.phone_normalized := regexp_replace(coalesce(new.phone_number, ''), '\D', '', 'g');
  if length(new.phone_normalized) < 10 then
    raise exception 'phone_number must contain at least 10 digits';
  end if;
  return new;
end;
$$;

drop trigger if exists tr_athlete_contacts_normalized on public.athlete_contacts;
create trigger tr_athlete_contacts_normalized
  before insert or update of phone_number on public.athlete_contacts
  for each row
  execute procedure public.athlete_contacts_set_normalized();

-- Campaign window: no logging texts or donations outside fundraiser dates (Central Time).
create or replace function public.enforce_contact_texted_in_campaign_window()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  d_start date;
  d_end date;
  today_ct date;
begin
  if new.texted_at is null then
    return new;
  end if;
  if tg_op = 'update' and old.texted_at is not distinct from new.texted_at then
    return new;
  end if;

  select f.start_date, f.end_date
    into d_start, d_end
  from public.athletes a
  join public.fundraisers f on f.id = a.fundraiser_id
  where a.id = new.athlete_id;

  if d_start is null or d_end is null then
    return new;
  end if;

  today_ct := (timezone('America/Chicago', now()))::date;
  if today_ct < d_start then
    raise exception 'Fundraising texts can be sent starting on the campaign start date.';
  end if;
  if today_ct > d_end then
    raise exception 'Fundraising texts cannot be sent after the campaign end date.';
  end if;

  return new;
end;
$$;

drop trigger if exists tr_athlete_contacts_campaign_window on public.athlete_contacts;
create trigger tr_athlete_contacts_campaign_window
  before insert or update of texted_at on public.athlete_contacts
  for each row
  execute procedure public.enforce_contact_texted_in_campaign_window();

create or replace function public.enforce_donation_in_campaign_window()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  d_start date;
  d_end date;
  today_ct date;
begin
  select f.start_date, f.end_date
    into d_start, d_end
  from public.fundraisers f
  where f.id = new.fundraiser_id;

  if d_start is null or d_end is null then
    return new;
  end if;

  today_ct := (timezone('America/Chicago', now()))::date;
  if today_ct < d_start or today_ct > d_end then
    raise exception 'Donations are only accepted between the campaign start and end dates (Central Time).';
  end if;

  return new;
end;
$$;

drop trigger if exists tr_donations_campaign_window on public.donations;
create trigger tr_donations_campaign_window
  before insert on public.donations
  for each row
  execute procedure public.enforce_donation_in_campaign_window();

create index if not exists idx_fundraisers_coach on public.fundraisers (coach_id);
create index if not exists idx_fundraisers_slug on public.fundraisers (unique_slug);
create index if not exists idx_athletes_user on public.athletes (user_id);
create index if not exists idx_athletes_fundraiser on public.athletes (fundraiser_id);
create index if not exists idx_athletes_token on public.athletes (unique_link_token);
create index if not exists idx_donations_fundraiser on public.donations (fundraiser_id);
create index if not exists idx_donations_athlete on public.donations (athlete_id);
create index if not exists idx_contacts_athlete on public.athlete_contacts (athlete_id);

-- one athlete profile per user per fundraiser (coach can participate alongside team)
create unique index if not exists athletes_fundraiser_user_uq
  on public.athletes (fundraiser_id, user_id);

-- Row Level Security
alter table public.school_requests enable row level security;
alter table public.fundraiser_codes enable row level security;
alter table public.fundraisers enable row level security;
alter table public.athletes enable row level security;
alter table public.donations enable row level security;
alter table public.athlete_contacts enable row level security;

-- school_requests: service-role only. Public intake is inserted by server actions.
revoke all on table public.school_requests from anon, authenticated;
grant select, insert, update, delete on table public.school_requests to service_role;

-- fundraiser_codes: coach can read rows assigned to their email
create policy "Coach can read assigned codes"
  on public.fundraiser_codes for select
  to authenticated
  using (
    assigned_to_email is not null
    and lower(trim(assigned_to_email)) = lower(trim(auth.jwt() ->> 'email'))
  );

create policy "Coach can update assigned unused codes"
  on public.fundraiser_codes for update
  to authenticated
  using (
    used = false
    and assigned_to_email is not null
    and lower(trim(assigned_to_email)) = lower(trim(auth.jwt() ->> 'email'))
  )
  with check (
    assigned_to_email is not null
    and lower(trim(assigned_to_email)) = lower(trim(auth.jwt() ->> 'email'))
  );

-- fundraisers: coach owns rows
create policy "Coach can read own fundraisers"
  on public.fundraisers for select
  to authenticated
  using (coach_id = auth.uid());

create policy "Coach can insert own fundraisers"
  on public.fundraisers for insert
  to authenticated
  with check (coach_id = auth.uid());

create policy "Coach can update own fundraisers"
  on public.fundraisers for update
  to authenticated
  using (coach_id = auth.uid())
  with check (coach_id = auth.uid());

-- fundraisers: athletes can read their campaign (use SECURITY DEFINER helper so
-- evaluating fundraisers RLS does not re-enter athletes RLS → no recursion)
create or replace function public.user_has_athlete_on_fundraiser(p_fundraiser_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.athletes a
    where a.fundraiser_id = p_fundraiser_id
      and a.user_id = auth.uid()
  );
$$;

revoke all on function public.user_has_athlete_on_fundraiser(uuid) from public;
grant execute on function public.user_has_athlete_on_fundraiser(uuid) to authenticated;
grant execute on function public.user_has_athlete_on_fundraiser(uuid) to service_role;

-- Top raisers (aggregates only — no donor PII). Athletes/coach on the campaign only.
create or replace function public.fundraiser_leaderboard_top(
  p_fundraiser_id uuid,
  p_limit int default 3
)
returns table (
  rank bigint,
  athlete_id uuid,
  full_name text,
  raised numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with allowed as (
    select (
      public.user_has_athlete_on_fundraiser(p_fundraiser_id)
      or exists (
        select 1 from public.fundraisers f
        where f.id = p_fundraiser_id and f.coach_id = auth.uid()
      )
    ) as ok
  ),
  sums as (
    select d.athlete_id, sum(d.amount)::numeric as raised
    from public.donations d
    cross join allowed
    where d.fundraiser_id = p_fundraiser_id
      and allowed.ok
    group by d.athlete_id
  ),
  ranked as (
    select
      row_number() over (order by s.raised desc, s.athlete_id asc) as rank,
      s.athlete_id,
      a.full_name,
      s.raised
    from sums s
    join public.athletes a
      on a.id = s.athlete_id and a.fundraiser_id = p_fundraiser_id
  )
  select r.rank, r.athlete_id, r.full_name, r.raised
  from ranked r
  where r.rank <= greatest(1, least(coalesce(nullif(p_limit, 0), 3), 50))
  order by r.rank;
$$;

revoke all on function public.fundraiser_leaderboard_top(uuid, integer) from public;
grant execute on function public.fundraiser_leaderboard_top(uuid, integer) to authenticated;
grant execute on function public.fundraiser_leaderboard_top(uuid, integer) to service_role;

create or replace function public.fundraiser_total_raised(p_fundraiser_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case
    when (
      public.user_has_athlete_on_fundraiser(p_fundraiser_id)
      or exists (
        select 1 from public.fundraisers f
        where f.id = p_fundraiser_id and f.coach_id = auth.uid()
      )
    )
    then coalesce(
      (
        select sum(d.amount)::numeric
        from public.donations d
        where d.fundraiser_id = p_fundraiser_id
      ),
      0::numeric
    )
    else null
  end;
$$;

revoke all on function public.fundraiser_total_raised(uuid) from public;
grant execute on function public.fundraiser_total_raised(uuid) to authenticated;
grant execute on function public.fundraiser_total_raised(uuid) to service_role;

create or replace function public.fundraiser_donation_totals_by_athlete(p_fundraiser_id uuid)
returns table (
  athlete_id uuid,
  donation_count bigint,
  raised_total numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with allowed as (
    select (
      public.user_has_athlete_on_fundraiser(p_fundraiser_id)
      or exists (
        select 1 from public.fundraisers f
        where f.id = p_fundraiser_id and f.coach_id = auth.uid()
      )
    ) as ok
  )
  select
    d.athlete_id,
    count(*)::bigint as donation_count,
    coalesce(sum(d.amount), 0)::numeric as raised_total
  from public.donations d
  cross join allowed
  where d.fundraiser_id = p_fundraiser_id
    and allowed.ok
  group by d.athlete_id;
$$;

revoke all on function public.fundraiser_donation_totals_by_athlete(uuid) from public;
grant execute on function public.fundraiser_donation_totals_by_athlete(uuid) to authenticated;
grant execute on function public.fundraiser_donation_totals_by_athlete(uuid) to service_role;

revoke all on function public.athlete_contacts_set_normalized() from public, anon, authenticated;
revoke all on function public.enforce_contact_texted_in_campaign_window() from public, anon, authenticated;
revoke all on function public.enforce_donation_in_campaign_window() from public, anon, authenticated;

create policy "Athlete can read fundraiser they belong to"
  on public.fundraisers for select
  to authenticated
  using (public.user_has_athlete_on_fundraiser(id));

-- athletes
create policy "Athlete can read self"
  on public.athletes for select
  to authenticated
  using (user_id = auth.uid());

create policy "Athlete can read visible teammates on same fundraiser"
  on public.athletes for select
  to authenticated
  using (
    show_on_team_roster = true
    and public.user_has_athlete_on_fundraiser(athletes.fundraiser_id)
  );

create policy "Athlete can insert self"
  on public.athletes for insert
  to authenticated
  with check (user_id = auth.uid());

create policy "Athlete can update self"
  on public.athletes for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "Coach can read athletes on own fundraiser"
  on public.athletes for select
  to authenticated
  using (
    exists (
      select 1 from public.fundraisers f
      where f.id = athletes.fundraiser_id and f.coach_id = auth.uid()
    )
  );

-- donations
create policy "Coach can read donations for own fundraiser"
  on public.donations for select
  to authenticated
  using (
    exists (
      select 1 from public.fundraisers f
      where f.id = donations.fundraiser_id and f.coach_id = auth.uid()
    )
  );

create policy "Athlete can read own donations"
  on public.donations for select
  to authenticated
  using (
    exists (
      select 1 from public.athletes a
      where a.id = donations.athlete_id and a.user_id = auth.uid()
    )
  );

-- athlete_contacts
create policy "Athlete manages own contacts"
  on public.athlete_contacts for all
  to authenticated
  using (
    exists (
      select 1 from public.athletes a
      where a.id = athlete_contacts.athlete_id and a.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.athletes a
      where a.id = athlete_contacts.athlete_id and a.user_id = auth.uid()
    )
  );

create policy "Coach can read contacts for own fundraiser"
  on public.athlete_contacts for select
  to authenticated
  using (
    exists (
      select 1
      from public.athletes a
      join public.fundraisers f on f.id = a.fundraiser_id
      where a.id = athlete_contacts.athlete_id
        and f.coach_id = auth.uid()
    )
  );

-- Storage: logos bucket (create in Dashboard or below)
insert into storage.buckets (id, name, public)
values ('logos', 'logos', true)
on conflict (id) do nothing;

-- Public bucket URLs still work without a SELECT policy. Listing stays private.
create policy "Authenticated read own logos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "Authenticated upload logos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "Authenticated update own logos"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "Authenticated delete own logos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

-- Campaign teams/groups (intake + live flag). Full DDL, RLS, and RPCs:
-- run migrations/add_campaign_groups.sql after the base schema.
alter table public.school_requests
  add column if not exists wants_campaign_groups boolean not null default false;
alter table public.fundraisers
  add column if not exists uses_campaign_groups boolean not null default false;

-- One signed Fundraising Services Agreement per campaign (see
-- migrations/add_organization_agreements.sql). Organizer e-signs on intake.
create table if not exists public.organization_agreements (
  id uuid primary key default gen_random_uuid(),
  organization_name text not null,
  school_state text,
  school_name text,
  sport_club_activity text,
  campaign_start_date date,
  campaign_end_date date,
  school_request_id uuid references public.school_requests (id),
  agreement_version text not null,
  signer_name text not null,
  signer_title text,
  signer_email text,
  signed_at timestamptz not null default now(),
  signed_ip text,
  signed_user_agent text,
  countersigned_by text,
  countersigned_title text,
  countersigned_at timestamptz,
  -- Estimated target GROSS for this campaign (225 ILCS 460/7(b)).
  estimated_target_gross numeric(12, 2),
  fee_model text not null default 'keep_100',
  created_at timestamptz default now()
);
alter table public.organization_agreements enable row level security;
revoke all on table public.organization_agreements from anon, authenticated;
grant select, insert, update, delete on table public.organization_agreements to service_role;
alter table public.organization_agreements
  add column if not exists school_name text,
  add column if not exists sport_club_activity text,
  add column if not exists campaign_start_date date,
  add column if not exists campaign_end_date date,
  add column if not exists school_request_id uuid references public.school_requests (id),
  add column if not exists estimated_target_gross numeric(12, 2);
alter table public.organization_agreements drop column if exists org_key;
alter table public.school_requests
  add column if not exists organization_agreement_id uuid references public.organization_agreements (id),
  add column if not exists signer_name text,
  add column if not exists signer_title text,
  add column if not exists estimated_goal numeric(12, 2);

-- SuperAdmin fundraiser create: organizer e-signs via token link.
-- See migrations/add_admin_fundraiser_sign_invites.sql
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
alter table public.admin_fundraiser_sign_invites enable row level security;
revoke all on table public.admin_fundraiser_sign_invites from anon, authenticated;
grant select, insert, update, delete on table public.admin_fundraiser_sign_invites to service_role;

-- Explicit Data API grants. After 2026-10-30, new public tables are not exposed automatically.
grant select, insert, update, delete on table public.fundraiser_codes to authenticated, service_role;
grant select, insert, update, delete on table public.fundraisers to authenticated, service_role;
grant select, insert, update, delete on table public.athletes to authenticated, service_role;
grant select, insert, update, delete on table public.donations to authenticated, service_role;
grant select, insert, update, delete on table public.athlete_contacts to authenticated, service_role;
