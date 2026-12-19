-- Payment campaigns under a payment_account (field trip, dues drive, etc.).
-- No required end date. Org admin can payout a campaign's net via Stripe Connect.
-- Fundraising campaigns stay on fundraisers + manual H&H payout (unchanged).

alter table public.payment_accounts
  add column if not exists stripe_connect_account_id text,
  add column if not exists stripe_connect_details_submitted boolean not null default false,
  add column if not exists stripe_connect_charges_enabled boolean not null default false,
  add column if not exists stripe_connect_payouts_enabled boolean not null default false;

create table if not exists public.payment_campaigns (
  id uuid primary key default gen_random_uuid(),
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid not null references auth.users (id),
  closed_at timestamptz,
  closed_by uuid references auth.users (id),
  last_payout_amount numeric(10, 2),
  last_payout_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_campaigns_account
  on public.payment_campaigns (payment_account_id);

create table if not exists public.payment_campaign_payouts (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  amount numeric(10, 2) not null,
  stripe_transfer_id text unique,
  status text not null default 'pending' check (
    status in ('pending', 'paid', 'failed')
  ),
  failure_message text,
  requested_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_campaign_payouts_campaign
  on public.payment_campaign_payouts (payment_campaign_id);

alter table public.program_bills
  add column if not exists payment_campaign_id uuid references public.payment_campaigns (id) on delete cascade;

alter table public.program_payments
  add column if not exists payment_campaign_id uuid references public.payment_campaigns (id) on delete set null;

create index if not exists idx_program_bills_campaign
  on public.program_bills (payment_campaign_id);

create index if not exists idx_program_payments_campaign
  on public.program_payments (payment_campaign_id);

alter table public.payment_campaigns enable row level security;
alter table public.payment_campaign_payouts enable row level security;

create policy "Members can read payment_campaigns"
  on public.payment_campaigns for select
  to authenticated
  using (
    exists (
      select 1 from public.payment_account_members m
      where m.payment_account_id = payment_campaigns.payment_account_id
        and m.user_id = auth.uid()
    )
  );

create policy "Members can read payment_campaign_payouts"
  on public.payment_campaign_payouts for select
  to authenticated
  using (
    exists (
      select 1 from public.payment_account_members m
      where m.payment_account_id = payment_campaign_payouts.payment_account_id
        and m.user_id = auth.uid()
    )
  );

grant select, insert, update, delete on table public.payment_campaigns to authenticated, service_role;
grant select, insert, update, delete on table public.payment_campaign_payouts to authenticated, service_role;
