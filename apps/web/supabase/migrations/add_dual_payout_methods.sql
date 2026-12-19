-- Dual payout methods: check (no electronic fee) vs Stripe Connect (fee withheld).
-- Applies to payment campaigns and fundraisers.

-- Payment campaign payouts: method + fee + net received
alter table public.payment_campaign_payouts
  add column if not exists method text not null default 'connect'
    check (method in ('check', 'connect')),
  add column if not exists fee_amount numeric(10, 2) not null default 0,
  add column if not exists net_amount numeric(10, 2),
  add column if not exists paid_at timestamptz,
  add column if not exists admin_note text;

-- Backfill net_amount for existing rows
update public.payment_campaign_payouts
set net_amount = amount
where net_amount is null;

alter table public.payment_campaign_payouts
  alter column net_amount set default 0;

-- Allow check payouts without a Stripe transfer id
-- (stripe_transfer_id already nullable)

-- Fundraisers: Express Connect for bank payouts
alter table public.fundraisers
  add column if not exists stripe_connect_account_id text,
  add column if not exists stripe_connect_details_submitted boolean not null default false,
  add column if not exists stripe_connect_charges_enabled boolean not null default false,
  add column if not exists stripe_connect_payouts_enabled boolean not null default false,
  add column if not exists last_payout_amount numeric(10, 2),
  add column if not exists last_payout_at timestamptz;

create unique index if not exists fundraisers_stripe_connect_account_id_uq
  on public.fundraisers (stripe_connect_account_id)
  where stripe_connect_account_id is not null;

create table if not exists public.fundraiser_payouts (
  id uuid primary key default gen_random_uuid(),
  fundraiser_id uuid not null references public.fundraisers (id) on delete cascade,
  method text not null check (method in ('check', 'connect')),
  -- Gross amount removed from available balance
  amount numeric(10, 2) not null,
  fee_amount numeric(10, 2) not null default 0,
  -- Amount org receives (check face value or Connect transfer)
  net_amount numeric(10, 2) not null,
  stripe_transfer_id text unique,
  status text not null default 'pending' check (
    status in ('pending', 'paid', 'failed', 'cancelled')
  ),
  failure_message text,
  admin_note text,
  requested_by uuid not null references auth.users (id),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_fundraiser_payouts_fundraiser
  on public.fundraiser_payouts (fundraiser_id);

alter table public.fundraiser_payouts enable row level security;

create policy "Coach can read own fundraiser_payouts"
  on public.fundraiser_payouts for select
  to authenticated
  using (
    exists (
      select 1 from public.fundraisers f
      where f.id = fundraiser_payouts.fundraiser_id
        and f.coach_id = auth.uid()
    )
  );

grant select, insert, update, delete on table public.fundraiser_payouts to authenticated, service_role;
