-- Close public intake inserts, tighten logo storage, restore RPC grants,
-- and recreate the missing leaderboard helper.
-- Intake writes already go through the service role in server actions.

-- school_requests / payment_requests: service-role only
drop policy if exists "Anyone can submit school request" on public.school_requests;
drop policy if exists "Public can insert payment_requests" on public.payment_requests;

revoke all on table public.school_requests from anon, authenticated;
revoke all on table public.payment_requests from anon, authenticated;
grant select, insert, update, delete on table public.school_requests to service_role;
grant select, insert, update, delete on table public.payment_requests to service_role;

-- Agreement and setup-code tables are also service-role only.
revoke all on table public.organization_agreements from anon, authenticated;
revoke all on table public.payment_agreements from anon, authenticated;
revoke all on table public.payment_account_codes from anon, authenticated;
grant select, insert, update, delete on table public.organization_agreements to service_role;
grant select, insert, update, delete on table public.payment_agreements to service_role;
grant select, insert, update, delete on table public.payment_account_codes to service_role;

-- Keep client tables reachable after the Data API grant change.
grant select, insert, update, delete on table public.fundraiser_codes to authenticated, service_role;
grant select, insert, update, delete on table public.fundraisers to authenticated, service_role;
grant select, insert, update, delete on table public.athletes to authenticated, service_role;
grant select, insert, update, delete on table public.donations to authenticated, service_role;
grant select, insert, update, delete on table public.athlete_contacts to authenticated, service_role;
grant select, insert, update, delete on table public.payment_accounts to authenticated, service_role;
grant select, insert, update, delete on table public.payment_account_members to authenticated, service_role;
grant select, insert, update, delete on table public.payment_account_invites to authenticated, service_role;
grant select, insert, update, delete on table public.payment_campaigns to authenticated, service_role;
grant select, insert, update, delete on table public.payment_campaign_payouts to authenticated, service_role;
grant select, insert, update, delete on table public.payment_campaign_members to authenticated, service_role;
grant select, insert, update, delete on table public.payment_campaign_invites to authenticated, service_role;
grant select, insert, update, delete on table public.payment_campaign_participants to authenticated, service_role;
grant select, insert, update, delete on table public.program_bills to authenticated, service_role;
grant select, insert, update, delete on table public.program_bill_lines to authenticated, service_role;
grant select, insert, update, delete on table public.program_payments to authenticated, service_role;
grant select, insert, update, delete on table public.fundraiser_payouts to authenticated, service_role;
grant select, insert, update, delete on table public.fundraiser_groups to authenticated, service_role;
grant select, insert, update, delete on table public.fundraiser_group_members to authenticated, service_role;
grant select, insert, update, delete on table public.fundraiser_group_managers to authenticated, service_role;

-- Logos: public bucket still serves object URLs. Listing the bucket is no longer public.
-- Signed-in users may only write files under their own user-id folder.
drop policy if exists "Public read logos" on storage.objects;
drop policy if exists "Authenticated upload logos" on storage.objects;
drop policy if exists "Authenticated update own logos" on storage.objects;
drop policy if exists "Authenticated delete own logos" on storage.objects;
drop policy if exists "Authenticated read own logos" on storage.objects;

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

-- Recreate leaderboard RPC if the live project never received it.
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

-- SECURITY DEFINER helpers must not be callable by anon.
revoke all on function public.user_has_athlete_on_fundraiser(uuid) from public, anon;
grant execute on function public.user_has_athlete_on_fundraiser(uuid) to authenticated, service_role;

revoke all on function public.fundraiser_leaderboard_top(uuid, integer) from public, anon;
grant execute on function public.fundraiser_leaderboard_top(uuid, integer) to authenticated, service_role;

revoke all on function public.fundraiser_total_raised(uuid) from public, anon;
grant execute on function public.fundraiser_total_raised(uuid) to authenticated, service_role;

revoke all on function public.fundraiser_donation_totals_by_athlete(uuid) from public, anon;
grant execute on function public.fundraiser_donation_totals_by_athlete(uuid) to authenticated, service_role;

revoke all on function public.user_group_manager_scope(uuid) from public, anon;
grant execute on function public.user_group_manager_scope(uuid) to authenticated, service_role;

revoke all on function public.fundraiser_groups_scoreboard(uuid) from public, anon;
grant execute on function public.fundraiser_groups_scoreboard(uuid) to authenticated, service_role;

revoke all on function public.fundraiser_group_manager_my_group_summary(uuid) from public, anon;
grant execute on function public.fundraiser_group_manager_my_group_summary(uuid) to authenticated, service_role;

revoke all on function public.fundraiser_group_manager_my_roster(uuid) from public, anon;
grant execute on function public.fundraiser_group_manager_my_roster(uuid) to authenticated, service_role;

revoke all on function public.athlete_contacts_set_normalized() from public, anon, authenticated;
revoke all on function public.enforce_contact_texted_in_campaign_window() from public, anon, authenticated;
revoke all on function public.enforce_donation_in_campaign_window() from public, anon, authenticated;
