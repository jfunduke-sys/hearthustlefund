-- Program payments (dues, invoices, payment requests) — separate from charitable donations.
-- Illinois professional-fundraiser workflow does not apply. Receipts must not say "donation".
-- Funds still land on the platform Stripe account (manual payout). Stripe Connect is not enabled.

create table if not exists public.program_bills (
  id uuid primary key default gen_random_uuid(),
  fundraiser_id uuid not null references public.fundraisers (id) on delete cascade,
  coach_id uuid not null references auth.users (id),
  athlete_id uuid references public.athletes (id) on delete set null,
  kind text not null check (kind in ('payment_request', 'invoice', 'team_dues')),
  status text not null default 'open' check (
    status in (
      'draft',
      'open',
      'viewed',
      'partially_paid',
      'paid',
      'overdue',
      'cancelled',
      'refunded'
    )
  ),
  title text not null,
  description text,
  payer_name text,
  payer_email text,
  payer_phone text,
  due_date date,
  notes text,
  unique_link_token text unique not null default gen_random_uuid()::text,
  sales_tax_org_acknowledged boolean not null default false,
  cancelled_at timestamptz,
  viewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_program_bills_fundraiser on public.program_bills (fundraiser_id);
create index if not exists idx_program_bills_token on public.program_bills (unique_link_token);
create index if not exists idx_program_bills_coach on public.program_bills (coach_id);

create table if not exists public.program_bill_lines (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.program_bills (id) on delete cascade,
  description text not null,
  quantity numeric(10, 2) not null default 1,
  unit_amount numeric(10, 2) not null,
  sort_order int not null default 0
);

create index if not exists idx_program_bill_lines_bill on public.program_bill_lines (bill_id);

create table if not exists public.program_payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.program_bills (id) on delete cascade,
  fundraiser_id uuid not null references public.fundraisers (id) on delete cascade,
  stripe_payment_id text unique not null,
  stripe_fee_cents integer,
  amount numeric(10, 2) not null,
  stated_amount numeric(10, 2) not null,
  electronic_payment_fee_amount numeric(10, 2) not null default 0,
  fee_payment_mode text,
  total_charged_amount numeric(10, 2),
  checkout_payment_method text,
  payer_name text,
  payer_email text,
  payer_phone text,
  created_at timestamptz not null default now()
);

create index if not exists idx_program_payments_bill on public.program_payments (bill_id);
create index if not exists idx_program_payments_fundraiser on public.program_payments (fundraiser_id);

alter table public.program_bills enable row level security;
alter table public.program_bill_lines enable row level security;
alter table public.program_payments enable row level security;

create policy "Head Organizer can manage program_bills"
  on public.program_bills for all
  to authenticated
  using (coach_id = auth.uid())
  with check (coach_id = auth.uid());

create policy "Head Organizer can manage program_bill_lines"
  on public.program_bill_lines for all
  to authenticated
  using (
    exists (
      select 1 from public.program_bills b
      where b.id = program_bill_lines.bill_id and b.coach_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.program_bills b
      where b.id = program_bill_lines.bill_id and b.coach_id = auth.uid()
    )
  );

create policy "Head Organizer can read program_payments"
  on public.program_payments for select
  to authenticated
  using (
    exists (
      select 1 from public.program_bills b
      where b.id = program_payments.bill_id and b.coach_id = auth.uid()
    )
  );

grant select, insert, update, delete on table public.program_bills to authenticated, service_role;
grant select, insert, update, delete on table public.program_bill_lines to authenticated, service_role;
grant select, insert, update, delete on table public.program_payments to authenticated, service_role;
