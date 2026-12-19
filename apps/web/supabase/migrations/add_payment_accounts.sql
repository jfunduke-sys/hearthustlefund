-- Payment collection as a separate product (not charitable fundraising).
-- Organizations get a payment_account with owner + co-organizers.
-- program_bills may attach to a payment_account instead of a fundraiser.

create table if not exists public.payment_agreements (
  id uuid primary key default gen_random_uuid(),
  organization_name text not null,
  school_name text,
  school_state text,
  agreement_version text not null,
  signer_name text not null,
  signer_title text,
  signer_email text,
  signed_at timestamptz not null,
  signed_ip text,
  signed_user_agent text,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  organization_name text not null,
  school_district text not null,
  school_street text not null default '',
  school_city text not null default '',
  school_state text not null default '',
  school_zip text not null default '',
  school_address text not null,
  program_name text,
  admin_name text not null,
  admin_first_name text not null default '',
  admin_last_name text not null default '',
  admin_email text not null,
  admin_phone text not null,
  notes text,
  request_source text not null default 'payment_collection' check (
    request_source in ('organization_registration', 'payment_collection')
  ),
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected')
  ),
  payment_agreement_id uuid references public.payment_agreements (id),
  signer_name text,
  signer_title text,
  sales_tax_org_acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.payment_agreements
  add column if not exists payment_request_id uuid references public.payment_requests (id);

create table if not exists public.payment_account_codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  created_by uuid references auth.users (id),
  assigned_to_email text not null,
  payment_request_id uuid references public.payment_requests (id),
  used boolean default false,
  used_at timestamptz,
  used_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id),
  code_used text references public.payment_account_codes (code),
  organization_name text not null,
  program_name text not null,
  school_state text,
  status text not null default 'active' check (
    status in ('active', 'suspended', 'cancelled')
  ),
  payment_request_id uuid references public.payment_requests (id),
  payment_agreement_id uuid references public.payment_agreements (id),
  created_at timestamptz not null default now()
);

create table if not exists public.payment_account_members (
  id uuid primary key default gen_random_uuid(),
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  email text,
  role text not null check (role in ('owner', 'co_organizer')),
  created_at timestamptz not null default now(),
  unique (payment_account_id, user_id)
);

create index if not exists idx_payment_account_members_user
  on public.payment_account_members (user_id);

create table if not exists public.payment_account_invites (
  id uuid primary key default gen_random_uuid(),
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  email text not null,
  token text unique not null default gen_random_uuid()::text,
  role text not null default 'co_organizer' check (role in ('co_organizer')),
  invited_by uuid not null references auth.users (id),
  accepted_at timestamptz,
  expires_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_account_invites_token
  on public.payment_account_invites (token);

alter table public.program_bills
  add column if not exists payment_account_id uuid references public.payment_accounts (id) on delete cascade;

alter table public.program_bills
  alter column fundraiser_id drop not null;

alter table public.program_bills
  drop constraint if exists program_bills_parent_chk;

alter table public.program_bills
  add constraint program_bills_parent_chk check (
    payment_account_id is not null or fundraiser_id is not null
  );

alter table public.program_payments
  add column if not exists payment_account_id uuid references public.payment_accounts (id) on delete cascade;

alter table public.program_payments
  alter column fundraiser_id drop not null;

alter table public.program_payments
  drop constraint if exists program_payments_parent_chk;

alter table public.program_payments
  add constraint program_payments_parent_chk check (
    payment_account_id is not null or fundraiser_id is not null
  );

create index if not exists idx_program_bills_payment_account
  on public.program_bills (payment_account_id);

alter table public.payment_agreements enable row level security;
alter table public.payment_requests enable row level security;
alter table public.payment_account_codes enable row level security;
alter table public.payment_accounts enable row level security;
alter table public.payment_account_members enable row level security;
alter table public.payment_account_invites enable row level security;

create policy "Members can read payment_accounts"
  on public.payment_accounts for select
  to authenticated
  using (
    exists (
      select 1 from public.payment_account_members m
      where m.payment_account_id = payment_accounts.id and m.user_id = auth.uid()
    )
  );

create policy "Members can read own payment_account_members"
  on public.payment_account_members for select
  to authenticated
  using (user_id = auth.uid());

create policy "Members can read payment_account_invites"
  on public.payment_account_invites for select
  to authenticated
  using (
    exists (
      select 1 from public.payment_account_members m
      where m.payment_account_id = payment_account_invites.payment_account_id
        and m.user_id = auth.uid()
    )
  );

-- payment_requests: service-role only. Public intake is inserted by server actions.
revoke all on table public.payment_requests from anon, authenticated;
grant select, insert, update, delete on table public.payment_requests to service_role;
revoke all on table public.payment_agreements from anon, authenticated;
grant select, insert, update, delete on table public.payment_agreements to service_role;
revoke all on table public.payment_account_codes from anon, authenticated;
grant select, insert, update, delete on table public.payment_account_codes to service_role;
grant select, insert, update, delete on table public.payment_accounts to authenticated, service_role;
grant select, insert, update, delete on table public.payment_account_members to authenticated, service_role;
grant select, insert, update, delete on table public.payment_account_invites to authenticated, service_role;
