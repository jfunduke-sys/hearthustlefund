-- Co-organizers are scoped to a payment campaign (not the whole payment account).
-- Account admin (owner) always has access to every campaign on the account.

create table if not exists public.payment_campaign_members (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  email text,
  created_at timestamptz not null default now(),
  unique (payment_campaign_id, user_id)
);

create index if not exists idx_payment_campaign_members_user
  on public.payment_campaign_members (user_id);

create index if not exists idx_payment_campaign_members_campaign
  on public.payment_campaign_members (payment_campaign_id);

create table if not exists public.payment_campaign_invites (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  email text not null,
  token text unique not null default gen_random_uuid()::text,
  invited_by uuid not null references auth.users (id),
  accepted_at timestamptz,
  expires_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_campaign_invites_token
  on public.payment_campaign_invites (token);

alter table public.payment_campaign_members enable row level security;
alter table public.payment_campaign_invites enable row level security;

create policy "Members can read payment_campaign_members"
  on public.payment_campaign_members for select
  to authenticated
  using (
    exists (
      select 1 from public.payment_account_members m
      where m.payment_account_id = payment_campaign_members.payment_account_id
        and m.user_id = auth.uid()
    )
  );

grant select, insert, update, delete on table public.payment_campaign_members to authenticated, service_role;
grant select, insert, update, delete on table public.payment_campaign_invites to authenticated, service_role;
