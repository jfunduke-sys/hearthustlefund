-- Bills, fundraisers, and setup codes are written only by the server.
-- Safe to apply before the matching code is deployed.

-- Bills: keep owner read access, drop direct writes.
drop policy if exists "Head Organizer can manage program_bills" on public.program_bills;
drop policy if exists "Head Organizer can read program_bills" on public.program_bills;
create policy "Head Organizer can read program_bills"
  on public.program_bills for select to authenticated
  using (coach_id = (select auth.uid()));

drop policy if exists "Head Organizer can manage program_bill_lines" on public.program_bill_lines;
drop policy if exists "Head Organizer can read program_bill_lines" on public.program_bill_lines;
create policy "Head Organizer can read program_bill_lines"
  on public.program_bill_lines for select to authenticated
  using (exists (
    select 1 from public.program_bills b
    where b.id = program_bill_lines.bill_id and b.coach_id = (select auth.uid())
  ));

drop policy if exists "Coach can insert own fundraisers" on public.fundraisers;
drop policy if exists "Coach can update own fundraisers" on public.fundraisers;
drop policy if exists "Coach can update assigned unused codes" on public.fundraiser_codes;

revoke insert, update, delete, truncate on table
  public.program_bills, public.program_bill_lines, public.fundraisers, public.fundraiser_codes
  from anon, authenticated;

-- Athletes: only an organizer adding themselves to their own fundraiser,
-- and only the roster visibility toggle, remain open to signed-in users.
drop policy if exists "Athlete can insert self" on public.athletes;
drop policy if exists "Organizer can add self as athlete" on public.athletes;
create policy "Organizer can add self as athlete"
  on public.athletes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.fundraisers f
      where f.id = athletes.fundraiser_id and f.coach_id = (select auth.uid())
    )
  );
revoke insert, update, delete, truncate on table public.athletes from anon, authenticated;
grant insert on table public.athletes to authenticated;
grant update (show_on_team_roster) on table public.athletes to authenticated;

-- One payout or refund at a time per campaign or fundraiser.
create table if not exists public.money_movement_locks (
  lock_key text primary key,
  holder uuid not null,
  expires_at timestamptz not null
);
alter table public.money_movement_locks enable row level security;
revoke all on table public.money_movement_locks from anon, authenticated;
grant select, insert, update, delete on table public.money_movement_locks to service_role;

create or replace function public.acquire_money_lock(p_key text, p_holder uuid, p_seconds integer)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  got uuid;
begin
  insert into public.money_movement_locks as l (lock_key, holder, expires_at)
  values (p_key, p_holder, now() + make_interval(secs => p_seconds))
  on conflict (lock_key) do update
    set holder = excluded.holder, expires_at = excluded.expires_at
    where l.expires_at < now()
  returning l.holder into got;
  return got is not null;
end;
$$;
revoke all on function public.acquire_money_lock(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.acquire_money_lock(text, uuid, integer) to service_role;

-- Image uploads only.
update storage.buckets
  set file_size_limit = 26214400,
      allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
  where id = 'logos';
update storage.buckets
  set file_size_limit = 2097152,
      allowed_mime_types = array['image/*']
  where id = 'participant-avatars';
