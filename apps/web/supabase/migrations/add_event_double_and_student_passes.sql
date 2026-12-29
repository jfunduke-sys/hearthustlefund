-- Optional double tickets (with outside-guest approval) and Free Student Passes.
-- Additive and safe for existing events: every existing ticket stays 'standard',
-- and events without a settings row keep both options off.

-- ---------------------------------------------------------------------------
-- Per-event settings. Service role only, because this holds the private code.
-- ---------------------------------------------------------------------------
create table if not exists public.event_pass_settings (
  payment_campaign_id uuid primary key references public.payment_campaigns (id) on delete cascade,
  double_enabled boolean not null default false,
  double_price numeric(10, 2) check (double_price is null or double_price > 0),
  student_enabled boolean not null default false,
  student_code text,
  student_cap integer check (student_cap is null or student_cap > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint event_pass_settings_double_price_required
    check (not double_enabled or double_price is not null),
  constraint event_pass_settings_student_code_required
    check (not student_enabled or student_code is not null)
);

create unique index if not exists idx_event_pass_settings_student_code
  on public.event_pass_settings (student_code)
  where student_code is not null;

-- ---------------------------------------------------------------------------
-- Double ticket orders. One row per checkout attempt, bound to its Stripe session.
-- ---------------------------------------------------------------------------
create table if not exists public.event_double_orders (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  program_bill_id uuid not null references public.program_bills (id) on delete cascade,
  program_payment_id uuid references public.program_payments (id) on delete set null,
  stripe_session_id text,
  price numeric(10, 2) not null check (price > 0),
  holder_name text not null,
  guest_first_name text not null,
  guest_last_name text not null,
  guest_outside boolean not null default false,
  guest_school text,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'refunded')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  refunded_at timestamptz,
  constraint event_double_orders_school_required
    check (not guest_outside or guest_school is not null)
);

create index if not exists idx_event_double_orders_bill
  on public.event_double_orders (program_bill_id);
create unique index if not exists idx_event_double_orders_settled_bill
  on public.event_double_orders (program_bill_id)
  where status <> 'pending';
create index if not exists idx_event_double_orders_payment
  on public.event_double_orders (program_payment_id);

-- ---------------------------------------------------------------------------
-- Pass details on event_tickets.
-- ---------------------------------------------------------------------------
alter table public.event_tickets
  add column if not exists pass_kind text not null default 'standard',
  add column if not exists pass_token uuid,
  add column if not exists double_order_id uuid references public.event_double_orders (id) on delete cascade,
  add column if not exists guest_first_name text,
  add column if not exists guest_last_name text,
  add column if not exists guest_outside boolean not null default false,
  add column if not exists guest_school text,
  add column if not exists approval_status text,
  add column if not exists decided_by uuid references auth.users (id) on delete set null,
  add column if not exists decided_by_label text,
  add column if not exists decided_at timestamptz,
  add column if not exists student_user_id uuid references auth.users (id) on delete set null,
  add column if not exists revoked_by uuid references auth.users (id) on delete set null,
  add column if not exists revoked_by_label text;

alter table public.event_tickets drop constraint if exists event_tickets_pass_kind_check;
alter table public.event_tickets add constraint event_tickets_pass_kind_check
  check (pass_kind in ('standard', 'double_main', 'double_guest', 'student'));

alter table public.event_tickets drop constraint if exists event_tickets_approval_check;
alter table public.event_tickets add constraint event_tickets_approval_check
  check (
    (not guest_outside and approval_status is null)
    or (
      guest_outside
      and pass_kind = 'double_guest'
      and guest_school is not null
      and approval_status in ('pending', 'approved', 'declined')
    )
  );

alter table public.event_tickets drop constraint if exists event_tickets_locked_check;
alter table public.event_tickets add constraint event_tickets_locked_check
  check (status <> 'checked_in' or approval_status is null or approval_status = 'approved');

alter table public.event_tickets drop constraint if exists event_tickets_pass_token_check;
alter table public.event_tickets add constraint event_tickets_pass_token_check
  check (pass_kind = 'standard' or pass_token is not null);

-- One main pass per bill, plus at most one guest pass for a double purchase.
create unique index if not exists idx_event_tickets_bill_seat
  on public.event_tickets (program_bill_id, (pass_kind = 'double_guest'));
drop index if exists public.idx_event_tickets_bill;

create unique index if not exists idx_event_tickets_pass_token
  on public.event_tickets (pass_token)
  where pass_token is not null;
create index if not exists idx_event_tickets_double_order
  on public.event_tickets (double_order_id)
  where double_order_id is not null;
create unique index if not exists idx_event_tickets_student_user
  on public.event_tickets (payment_campaign_id, student_user_id)
  where pass_kind = 'student' and student_user_id is not null;

-- Refunded double passes and revoked student passes stay void.
-- The name on a student pass never changes.
create or replace function public.guard_event_pass_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.pass_kind <> 'standard' then
    if old.status = 'void' and new.status <> 'void' then
      raise exception 'A voided pass cannot be restored.';
    end if;
    if old.pass_kind = 'student' and new.holder_name is distinct from old.holder_name then
      raise exception 'The name on a Free Student Pass cannot be changed.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_event_pass_update on public.event_tickets;
create trigger guard_event_pass_update
  before update on public.event_tickets
  for each row execute function public.guard_event_pass_update();

-- ---------------------------------------------------------------------------
-- Audit trail for guest decisions and edits.
-- ---------------------------------------------------------------------------
create table if not exists public.event_guest_decisions (
  id uuid primary key default gen_random_uuid(),
  payment_campaign_id uuid not null references public.payment_campaigns (id) on delete cascade,
  event_ticket_id uuid not null references public.event_tickets (id) on delete cascade,
  action text not null check (action in ('approved', 'declined', 'edited', 'replaced')),
  guest_name text not null,
  guest_school text,
  actor_id uuid references auth.users (id) on delete set null,
  actor_label text,
  created_at timestamptz not null default now()
);
create index if not exists idx_event_guest_decisions_ticket
  on public.event_guest_decisions (event_ticket_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Failed student code attempts, for rate limiting.
-- ---------------------------------------------------------------------------
create table if not exists public.event_student_code_failures (
  id bigint generated always as identity primary key,
  bucket text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_event_student_code_failures_bucket
  on public.event_student_code_failures (bucket, created_at desc);
create index if not exists idx_event_student_code_failures_created
  on public.event_student_code_failures (created_at);

alter table public.event_pass_settings enable row level security;
alter table public.event_double_orders enable row level security;
alter table public.event_guest_decisions enable row level security;
alter table public.event_student_code_failures enable row level security;

revoke all on table public.event_pass_settings, public.event_double_orders,
  public.event_guest_decisions, public.event_student_code_failures
  from public, anon, authenticated;
grant select, insert, update, delete on table public.event_pass_settings,
  public.event_double_orders, public.event_guest_decisions,
  public.event_student_code_failures to service_role;

-- ---------------------------------------------------------------------------
-- Issue both passes for a paid double order. Idempotent.
-- ---------------------------------------------------------------------------
create or replace function public.issue_double_event_passes(
  p_order_id uuid,
  p_payment_id uuid,
  p_main_code text,
  p_guest_code text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.event_double_orders%rowtype;
  v_bill public.program_bills%rowtype;
  v_payment public.program_payments%rowtype;
  v_main_id uuid;
  v_guest_name text;
  v_line text;
begin
  select * into v_order from public.event_double_orders where id = p_order_id;
  if not found then
    return jsonb_build_object('result', 'unknown_order');
  end if;

  select * into v_bill from public.program_bills where id = v_order.program_bill_id for update;
  select * into v_order from public.event_double_orders where id = p_order_id for update;
  select * into v_payment from public.program_payments where id = p_payment_id;

  if v_payment.id is null or v_payment.bill_id <> v_order.program_bill_id then
    return jsonb_build_object('result', 'unknown_order');
  end if;

  if v_order.status = 'refunded' or v_payment.refunded_at is not null then
    return jsonb_build_object('result', 'refunded');
  end if;

  if v_order.status = 'paid' then
    select id into v_main_id from public.event_tickets
    where double_order_id = v_order.id and pass_kind = 'double_main';
    return jsonb_build_object('result', 'existing', 'ticketId', v_main_id);
  end if;

  if abs(v_payment.stated_amount - v_order.price) > 0.009 then
    return jsonb_build_object('result', 'price_mismatch');
  end if;

  if v_bill.status in ('cancelled', 'paid', 'refunded')
     or exists (select 1 from public.event_tickets where program_bill_id = v_bill.id) then
    return jsonb_build_object('result', 'conflict');
  end if;

  v_guest_name := v_order.guest_first_name || ' ' || v_order.guest_last_name;
  v_line := v_bill.title || ' · Double ticket';

  delete from public.program_bill_lines where bill_id = v_bill.id;
  insert into public.program_bill_lines (bill_id, description, quantity, unit_amount, sort_order)
  values (v_bill.id, v_line, 1, v_order.price, 0);

  update public.program_bills
  set status = 'paid', student_name = v_order.holder_name
  where id = v_bill.id;

  update public.event_double_orders
  set status = 'paid', paid_at = now(), program_payment_id = v_payment.id
  where id = v_order.id;

  insert into public.event_tickets (
    payment_campaign_id, payment_account_id, payment_campaign_participant_id,
    program_bill_id, program_payment_id, holder_name, admit_code, status,
    pass_kind, pass_token, double_order_id
  ) values (
    v_order.payment_campaign_id, v_bill.payment_account_id, v_bill.payment_campaign_participant_id,
    v_bill.id, v_payment.id, v_order.holder_name, p_main_code, 'issued',
    'double_main', gen_random_uuid(), v_order.id
  ) returning id into v_main_id;

  insert into public.event_tickets (
    payment_campaign_id, payment_account_id, payment_campaign_participant_id,
    program_bill_id, program_payment_id, holder_name, admit_code, status,
    pass_kind, pass_token, double_order_id,
    guest_first_name, guest_last_name, guest_outside, guest_school, approval_status
  ) values (
    v_order.payment_campaign_id, v_bill.payment_account_id, v_bill.payment_campaign_participant_id,
    v_bill.id, v_payment.id, v_guest_name, p_guest_code, 'issued',
    'double_guest', gen_random_uuid(), v_order.id,
    v_order.guest_first_name, v_order.guest_last_name, v_order.guest_outside,
    case when v_order.guest_outside then v_order.guest_school end,
    case when v_order.guest_outside then 'pending' end
  );

  return jsonb_build_object('result', 'issued', 'ticketId', v_main_id);
end;
$$;

-- Void both passes when the double purchase is refunded.
create or replace function public.refund_double_event_passes(p_payment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.event_double_orders%rowtype;
begin
  select * into v_order from public.event_double_orders
  where program_payment_id = p_payment_id and status in ('paid', 'refunded');
  if not found then
    return false;
  end if;

  perform 1 from public.program_bills where id = v_order.program_bill_id for update;
  update public.event_double_orders
  set status = 'refunded', refunded_at = coalesce(refunded_at, now())
  where id = v_order.id;
  update public.event_tickets
  set status = 'void', voided_at = now()
  where double_order_id = v_order.id and status <> 'void';
  return true;
end;
$$;

-- Void in the same transaction that records the refund.
create or replace function public.void_double_passes_on_refund()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refund_double_event_passes(new.id);
  return new;
end;
$$;

drop trigger if exists void_double_passes_on_refund on public.program_payments;
create trigger void_double_passes_on_refund
  after update of refunded_at on public.program_payments
  for each row
  when (old.refunded_at is null and new.refunded_at is not null)
  execute function public.void_double_passes_on_refund();

revoke all on function public.void_double_passes_on_refund() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Claim a Free Student Pass. Locks the event row so claims run one at a time.
-- ---------------------------------------------------------------------------
create or replace function public.claim_free_student_pass(
  p_campaign_id uuid,
  p_code text,
  p_user_id uuid,
  p_full_name text,
  p_email text,
  p_admit_code text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign public.payment_campaigns%rowtype;
  v_settings public.event_pass_settings%rowtype;
  v_ticket public.event_tickets%rowtype;
  v_part public.payment_campaign_participants%rowtype;
  v_old_bill public.program_bills%rowtype;
  v_part_id uuid;
  v_bill_id uuid;
  v_title text;
  v_count integer;
begin
  if p_user_id is null then
    return jsonb_build_object('result', 'sign_in_required');
  end if;

  select * into v_campaign from public.payment_campaigns where id = p_campaign_id for update;
  if not found then
    return jsonb_build_object('result', 'invalid_code');
  end if;

  select * into v_settings from public.event_pass_settings
  where payment_campaign_id = p_campaign_id for update;
  if not found or v_settings.student_code is null or v_settings.student_code <> p_code then
    return jsonb_build_object('result', 'invalid_code');
  end if;

  select * into v_ticket from public.event_tickets
  where payment_campaign_id = p_campaign_id and pass_kind = 'student' and student_user_id = p_user_id;
  if found then
    return jsonb_build_object(
      'result', 'existing', 'ticketId', v_ticket.id,
      'passToken', v_ticket.pass_token, 'status', v_ticket.status
    );
  end if;

  if not v_settings.student_enabled
     or v_campaign.kind <> 'event'
     or coalesce(v_campaign.amount_due, 0) <= 0 then
    return jsonb_build_object('result', 'disabled');
  end if;
  if v_campaign.status <> 'open' then
    return jsonb_build_object('result', 'closed');
  end if;

  if v_settings.student_cap is not null then
    select count(*) into v_count from public.event_tickets
    where payment_campaign_id = p_campaign_id and pass_kind = 'student' and status <> 'void';
    if v_count >= v_settings.student_cap then
      return jsonb_build_object('result', 'cap_reached');
    end if;
  end if;

  if v_campaign.max_tickets is not null then
    select count(*) into v_count from public.event_tickets
    where payment_campaign_id = p_campaign_id and status <> 'void';
    if v_count >= v_campaign.max_tickets then
      return jsonb_build_object('result', 'at_capacity');
    end if;
  end if;

  select * into v_part from public.payment_campaign_participants
  where payment_campaign_id = p_campaign_id and user_id = p_user_id for update;
  if found then
    if exists (
      select 1 from public.event_tickets
      where payment_campaign_participant_id = v_part.id and status <> 'void'
    ) or exists (
      select 1 from public.program_payments
      where payment_campaign_participant_id = v_part.id and refunded_at is null
    ) then
      return jsonb_build_object('result', 'has_ticket');
    end if;
    if v_part.program_bill_id is not null then
      select * into v_old_bill from public.program_bills where id = v_part.program_bill_id for update;
      if v_old_bill.status in ('paid', 'partially_paid') then
        return jsonb_build_object('result', 'has_ticket');
      end if;
      if v_old_bill.status in ('draft', 'open', 'viewed', 'overdue') then
        update public.program_bills
        set status = 'cancelled', cancelled_at = now()
        where id = v_old_bill.id;
      end if;
    end if;
    v_part_id := v_part.id;
    update public.payment_campaign_participants
    set full_name = p_full_name, email = coalesce(email, p_email)
    where id = v_part_id;
  else
    insert into public.payment_campaign_participants (
      payment_campaign_id, payment_account_id, full_name, email, user_id
    ) values (
      p_campaign_id, v_campaign.payment_account_id, p_full_name, p_email, p_user_id
    ) returning id into v_part_id;
  end if;

  v_title := v_campaign.title || ' · Free Student Pass · ' || p_full_name;
  insert into public.program_bills (
    payment_account_id, payment_campaign_id, fundraiser_id, coach_id, athlete_id,
    payment_campaign_participant_id, student_name, kind, status, title,
    payer_name, payer_email, sales_tax_org_acknowledged
  ) values (
    v_campaign.payment_account_id, p_campaign_id, null, v_campaign.created_by, null,
    v_part_id, p_full_name, 'event_ticket', 'paid', v_title,
    null, p_email, true
  ) returning id into v_bill_id;

  insert into public.program_bill_lines (bill_id, description, quantity, unit_amount, sort_order)
  values (v_bill_id, v_title, 1, 0, 0);

  update public.payment_campaign_participants set program_bill_id = v_bill_id where id = v_part_id;

  insert into public.event_tickets (
    payment_campaign_id, payment_account_id, payment_campaign_participant_id,
    program_bill_id, holder_name, admit_code, status,
    pass_kind, pass_token, student_user_id
  ) values (
    p_campaign_id, v_campaign.payment_account_id, v_part_id,
    v_bill_id, p_full_name, p_admit_code, 'issued',
    'student', gen_random_uuid(), p_user_id
  ) returning * into v_ticket;

  return jsonb_build_object(
    'result', 'claimed', 'ticketId', v_ticket.id,
    'passToken', v_ticket.pass_token, 'status', v_ticket.status
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Check-in: same behavior for standard tickets. Locked guests are rejected and
-- student passes wait for staff confirmation.
-- ---------------------------------------------------------------------------
alter table public.event_checkins drop constraint if exists event_checkins_result_check;
alter table public.event_checkins add constraint event_checkins_result_check
  check (result in ('admitted', 'already_used', 'invalid', 'void', 'wrong_event', 'locked'));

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

-- Staff confirmed the student ID at the door.
create or replace function public.confirm_student_pass_check_in(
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
  v_out jsonb;
begin
  perform set_config('hh.confirm_student_id', 'on', true);
  v_out := public.check_in_event_ticket(p_campaign_id, p_code, p_scanner_user_id, p_station_label);
  perform set_config('hh.confirm_student_id', 'off', true);
  return v_out;
end;
$$;

revoke all on function public.confirm_student_pass_check_in(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.confirm_student_pass_check_in(uuid, text, uuid, text) to service_role;
revoke all on function public.issue_double_event_passes(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.issue_double_event_passes(uuid, uuid, text, text) to service_role;
revoke all on function public.refund_double_event_passes(uuid) from public, anon, authenticated;
grant execute on function public.refund_double_event_passes(uuid) to service_role;
revoke all on function public.claim_free_student_pass(uuid, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_free_student_pass(uuid, text, uuid, text, text, text) to service_role;
revoke all on function public.guard_event_pass_update() from public, anon, authenticated;
