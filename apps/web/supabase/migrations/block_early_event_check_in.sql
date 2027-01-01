-- Door scans before the event date must not mark a ticket used.
alter table public.event_checkins drop constraint if exists event_checkins_result_check;
alter table public.event_checkins add constraint event_checkins_result_check
  check (result in (
    'admitted',
    'already_used',
    'invalid',
    'void',
    'wrong_event',
    'locked',
    'too_early'
  ));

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
  v_event_date date;
  v_today date;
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

  select event_date into v_event_date
  from public.payment_campaigns
  where id = p_campaign_id;
  v_today := (now() at time zone 'America/Chicago')::date;

  if v_ticket.status = 'void' then
    v_result := 'void';
  elsif v_ticket.status = 'checked_in' then
    v_result := 'already_used';
  elsif v_event_date is not null and v_today < v_event_date then
    v_result := 'too_early';
  elsif v_ticket.approval_status in ('pending', 'declined') then
    v_result := 'locked';
  elsif v_ticket.pass_kind = 'student'
        and coalesce(current_setting('hh.confirm_student_id', true), '') <> 'on' then
    return jsonb_build_object(
      'result', 'confirm_required',
      'holderName', v_ticket.holder_name,
      'admitCode', v_ticket.admit_code,
      'checkedInAt', null,
      'stationLabel', v_station,
      'ticketStatus', v_ticket.status
    );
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
