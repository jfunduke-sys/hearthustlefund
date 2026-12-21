-- Event ticketing safety: capacity, ticket email tracking, tighter RLS,
-- and no cross-organization names on wrong-event scans.

alter table public.payment_campaigns
  add column if not exists max_tickets integer;

alter table public.payment_campaigns
  drop constraint if exists payment_campaigns_max_tickets_check;
alter table public.payment_campaigns
  add constraint payment_campaigns_max_tickets_check
  check (max_tickets is null or max_tickets > 0);

comment on column public.payment_campaigns.max_tickets is
  'Optional event capacity. Null means no cap.';

alter table public.event_tickets
  add column if not exists ticket_email_sent_at timestamptz;

create or replace function public.event_has_capacity(p_campaign_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer;
  v_used integer;
begin
  select max_tickets into v_max
  from public.payment_campaigns
  where id = p_campaign_id
  for update;

  if not found then
    return false;
  end if;
  if v_max is null then
    return true;
  end if;

  select count(*) into v_used
  from public.event_tickets
  where payment_campaign_id = p_campaign_id
    and status <> 'void';

  return v_used < v_max;
end;
$$;

revoke all on function public.event_has_capacity(uuid) from public, anon, authenticated;
grant execute on function public.event_has_capacity(uuid) to service_role;

drop policy if exists "Members can read event_tickets" on public.event_tickets;
create policy "Members can read event_tickets"
  on public.event_tickets for select
  to authenticated
  using (
    exists (
      select 1
      from public.payment_campaigns c
      join public.payment_account_members m
        on m.payment_account_id = c.payment_account_id
      where c.id = event_tickets.payment_campaign_id
        and m.user_id = auth.uid()
        and (
          m.role = 'owner'
          or exists (
            select 1
            from public.payment_campaign_members cm
            where cm.payment_campaign_id = c.id
              and cm.user_id = auth.uid()
          )
        )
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
        and (
          m.role = 'owner'
          or exists (
            select 1
            from public.payment_campaign_members cm
            where cm.payment_campaign_id = c.id
              and cm.user_id = auth.uid()
          )
        )
    )
  );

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
  v_campaign_account uuid;
  v_result text;
  v_station text;
  v_updated int;
  v_same_org boolean;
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
      select payment_account_id into v_campaign_account
      from public.payment_campaigns
      where id = p_campaign_id;
      v_same_org := v_campaign_account is not null
        and v_other.payment_account_id = v_campaign_account;

      insert into public.event_checkins (
        payment_campaign_id, event_ticket_id, scanned_code, result,
        holder_name, scanned_by, station_label
      ) values (
        p_campaign_id, v_other.id, v_code, v_result,
        case when v_same_org then v_other.holder_name else null end,
        p_scanner_user_id, v_station
      );
      return jsonb_build_object(
        'result', v_result,
        'holderName', case when v_same_org then v_other.holder_name else null end,
        'admitCode', v_code,
        'checkedInAt', case when v_same_org then v_other.checked_in_at else null end,
        'stationLabel', case when v_same_org then v_other.checked_in_station else v_station end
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
