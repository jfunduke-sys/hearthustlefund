-- Payment-campaign participants (separate from fundraising athletes).
-- Join code → student creates a personal pay link credited to the campaign.

alter table public.payment_campaigns
  add column if not exists join_code text;

create unique index if not exists idx_payment_campaigns_join_code
  on public.payment_campaigns (join_code)
  where join_code is not null;

comment on column public.payment_campaigns.join_code is
  'Public join code for students/parents to create a personal pay link on this campaign.';

create table if not exists public.payment_campaign_participants (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  program_bill_id uuid references public.program_bills (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_campaign_participants_campaign
  on public.payment_campaign_participants (payment_campaign_id);

create index if not exists idx_payment_campaign_participants_bill
  on public.payment_campaign_participants (program_bill_id);

alter table public.program_bills
  add column if not exists student_name text,
  add column if not exists payment_campaign_participant_id uuid
    references public.payment_campaign_participants (id) on delete set null;

create index if not exists idx_program_bills_campaign_participant
  on public.program_bills (payment_campaign_participant_id);

alter table public.program_payments
  add column if not exists student_name text,
  add column if not exists payment_campaign_participant_id uuid
    references public.payment_campaign_participants (id) on delete set null;

create index if not exists idx_program_payments_campaign_participant
  on public.program_payments (payment_campaign_participant_id);

alter table public.payment_campaign_participants enable row level security;

create policy "Members can read payment_campaign_participants"
  on public.payment_campaign_participants for select
  to authenticated
  using (
    exists (
      select 1 from public.payment_account_members m
      where m.payment_account_id = payment_campaign_participants.payment_account_id
        and m.user_id = auth.uid()
    )
  );

grant select, insert, update, delete on table public.payment_campaign_participants to authenticated, service_role;
