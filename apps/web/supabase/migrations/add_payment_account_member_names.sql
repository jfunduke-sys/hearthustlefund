-- Persist Account Admin / co-organizer display name + title on membership rows.
alter table public.payment_account_members
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists title text;

comment on column public.payment_account_members.first_name is
  'Organizer first name from registration / invite.';
comment on column public.payment_account_members.last_name is
  'Organizer last name from registration / invite.';
comment on column public.payment_account_members.title is
  'Organizer title/role (e.g. Athletic Director).';
