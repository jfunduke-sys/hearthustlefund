-- Event ticketing on payment campaigns.
-- Admit codes are issued after payment and can be checked in once.
-- light_show_join_code is reserved for a later phone-flashlight join; unused until then.
-- Run in the Supabase SQL editor on existing projects.

alter table public.payment_campaigns
  add column if not exists kind text not null default 'payment',
  add column if not exists light_show_join_code text,
  add column if not exists light_show_enabled boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'payment_campaigns_kind_check'
      and conrelid = 'public.payment_campaigns'::regclass
  ) then
    alter table public.payment_campaigns
      add constraint payment_campaigns_kind_check
      check (kind in ('payment', 'event'));
  end if;
end $$;

create unique index if not exists idx_payment_campaigns_light_show_join_code
  on public.payment_campaigns (light_show_join_code)
  where light_show_join_code is not null;

comment on column public.payment_campaigns.kind is
  'payment = dues/fees. event = ticketed event with admit codes and door check-in.';
comment on column public.payment_campaigns.light_show_join_code is
  'Reserved join code for a later phone flashlight show. Not used until light_show_enabled is true.';
comment on column public.payment_campaigns.light_show_enabled is
  'When true, participants can join the event flashlight show with light_show_join_code.';

create table if not exists public.event_tickets (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  payment_account_id uuid not null references public.payment_accounts (id) on delete cascade,
  payment_campaign_participant_id uuid references public.payment_campaign_participants (id) on delete set null,
  program_bill_id uuid not null references public.program_bills (id) on delete cascade,
  program_payment_id uuid references public.program_payments (id) on delete set null,
  holder_name text not null,
  admit_code text not null,
  status text not null default 'issued' check (status in ('issued', 'checked_in', 'void')),
  issued_at timestamptz not null default now(),
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users (id) on delete set null,
  checked_in_station text,
  voided_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_event_tickets_admit_code
  on public.event_tickets (admit_code);

create unique index if not exists idx_event_tickets_bill
  on public.event_tickets (program_bill_id);

create index if not exists idx_event_tickets_campaign
  on public.event_tickets (payment_campaign_id);

create index if not exists idx_event_tickets_campaign_status
  on public.event_tickets (payment_campaign_id, status);

create table if not exists public.event_checkins (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  event_ticket_id uuid references public.event_tickets (id) on delete set null,
  scanned_code text not null,
  result text not null check (
    result in ('admitted', 'already_used', 'invalid', 'void', 'wrong_event')
  ),
  holder_name text,
  scanned_by uuid references auth.users (id) on delete set null,
  station_label text,
  created_at timestamptz not null default now()
);

create index if not exists idx_event_checkins_campaign_created
  on public.event_checkins (payment_campaign_id, created_at desc);

alter table public.event_tickets enable row level security;
alter table public.event_checkins enable row level security;

drop policy if exists "Members can read event_tickets" on public.event_tickets;
create policy "Members can read event_tickets"
  on public.event_tickets for select
  to authenticated
  using (
    exists (
      select 1 from public.payment_account_members m
      where m.payment_account_id = event_tickets.payment_account_id
        and m.user_id = auth.uid()
    )
  );

drop policy if exists "Members can read event_checkins" on public.event_checkins;
create policy "Members can read event_checkins"
  on public.event_checkins for select
  to authenticated
  using (
    exists (
      select 1
      from public.payment_campaigns c
      join public.payment_account_members m
        on m.payment_account_id = c.payment_account_id
      where c.id = event_checkins.payment_campaign_id
        and m.user_id = auth.uid()
    )
  );

grant select, insert, update, delete on table public.event_tickets to authenticated, service_role;
grant select, insert, update, delete on table public.event_checkins to authenticated, service_role;

-- Atomic single-use check-in. Concurrent scanners lock only the matching ticket row.
create or replace function public.check_in_event_ticket(
  p_campaign_id uuid,
  p_code text,
  p_scanner_user_id uuid,
  p_station_label text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_ticket public.event_tickets%rowtype;
  v_other public.event_tickets%rowtype;
  v_result text;
  v_station text;
  v_updated int;
begin
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_station := nullif(trim(coalesce(p_station_label, '')), '');

  if v_code = '' then
    insert into public.event_checkins (
      payment_campaign_id, scanned_code, result, scanned_by, station_label
    ) values (
      p_campaign_id, coalesce(p_code, ''), 'invalid', p_scanner_user_id, v_station
    );
    return jsonb_build_object(
      'result', 'invalid',
      'holderName', null,
      'admitCode', v_code,
      'checkedInAt', null,
      'stationLabel', v_station
    );
  end if;

  select * into v_ticket
  from public.event_tickets
  where payment_campaign_id = p_campaign_id
    and admit_code = v_code
  for update;

  if not found then
    select * into v_other
    from public.event_tickets
    where admit_code = v_code;

    if found then
      v_result := 'wrong_event';
      insert into public.event_checkins (
        payment_campaign_id, event_ticket_id, scanned_code, result,
        holder_name, scanned_by, station_label
      ) values (
        p_campaign_id, v_other.id, v_code, v_result,
        v_other.holder_name, p_scanner_user_id, v_station
      );
      return jsonb_build_object(
        'result', v_result,
        'holderName', v_other.holder_name,
        'admitCode', v_code,
        'checkedInAt', v_other.checked_in_at,
        'stationLabel', v_other.checked_in_station
      );
    end if;

    insert into public.event_checkins (
      payment_campaign_id, scanned_code, result, scanned_by, station_label
    ) values (
      p_campaign_id, v_code, 'invalid', p_scanner_user_id, v_station
    );
    return jsonb_build_object(
      'result', 'invalid',
      'holderName', null,
      'admitCode', v_code,
      'checkedInAt', null,
      'stationLabel', v_station
    );
  end if;

  if v_ticket.status = 'void' then
    v_result := 'void';
  elsif v_ticket.status = 'checked_in' then
    v_result := 'already_used';
  else
    update public.event_tickets
    set
      status = 'checked_in',
      checked_in_at = now(),
      checked_in_by = p_scanner_user_id,
      checked_in_station = v_station
    where id = v_ticket.id
      and status = 'issued';
    get diagnostics v_updated = row_count;
    if v_updated = 1 then
      v_result := 'admitted';
      v_ticket.status := 'checked_in';
      v_ticket.checked_in_at := now();
      v_ticket.checked_in_station := v_station;
    else
      select * into v_ticket from public.event_tickets where id = v_ticket.id;
      v_result := case
        when v_ticket.status = 'void' then 'void'
        else 'already_used'
      end;
    end if;
  end if;

  insert into public.event_checkins (
    payment_campaign_id, event_ticket_id, scanned_code, result,
    holder_name, scanned_by, station_label
  ) values (
    p_campaign_id, v_ticket.id, v_code, v_result,
    v_ticket.holder_name, p_scanner_user_id, v_station
  );

  return jsonb_build_object(
    'result', v_result,
    'holderName', v_ticket.holder_name,
    'admitCode', v_ticket.admit_code,
    'checkedInAt', v_ticket.checked_in_at,
    'stationLabel', coalesce(v_ticket.checked_in_station, v_station),
    'ticketStatus', v_ticket.status
  );
end;
$$;

revoke all on function public.check_in_event_ticket(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.check_in_event_ticket(uuid, text, uuid, text) to service_role;
