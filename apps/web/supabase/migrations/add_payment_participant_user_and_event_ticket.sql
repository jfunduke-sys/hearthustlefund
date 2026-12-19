-- Link payment-campaign participants to signed-in users (mobile dashboard).
-- Allow event_ticket bills for admission flows.

alter table public.payment_campaign_participants
  add column if not exists user_id uuid references auth.users (id) on delete set null;

create unique index if not exists idx_payment_campaign_participants_campaign_user
  on public.payment_campaign_participants (payment_campaign_id, user_id)
  where user_id is not null;

do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.program_bills'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.program_bills drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.program_bills
  add constraint program_bills_kind_check
  check (kind in ('payment_request', 'invoice', 'team_dues', 'event_ticket'));
