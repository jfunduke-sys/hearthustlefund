-- Distinguish organization registration from standalone payment-collection requests.
-- Existing rows are backfilled from the intake notes prefix.

alter table public.payment_requests
  add column if not exists request_source text;

update public.payment_requests
set request_source = case
  when notes ilike 'Source: Organization registration%' then 'organization_registration'
  else 'payment_collection'
end
where request_source is null;

alter table public.payment_requests
  alter column request_source set default 'payment_collection';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'payment_requests_request_source_check'
  ) then
    alter table public.payment_requests
      add constraint payment_requests_request_source_check
      check (
        request_source in ('organization_registration', 'payment_collection')
      );
  end if;
end $$;

comment on column public.payment_requests.request_source is
  'organization_registration = Main Organizer account signup; payment_collection = standalone payment-collection request.';

alter table public.payment_campaigns
  add column if not exists admin_assist_note text;

alter table public.payment_accounts
  add column if not exists admin_assist_note text;
