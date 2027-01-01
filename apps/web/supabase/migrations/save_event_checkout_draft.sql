-- Keep the ticket choice and guest details on an unpaid event bill so a
-- shared payment link can reopen with the same Double selection.
alter table public.program_bills
  add column if not exists checkout_ticket_choice text,
  add column if not exists checkout_guest_first_name text,
  add column if not exists checkout_guest_last_name text,
  add column if not exists checkout_guest_outside boolean,
  add column if not exists checkout_guest_school text;

alter table public.program_bills
  drop constraint if exists program_bills_checkout_ticket_choice_check;

alter table public.program_bills
  add constraint program_bills_checkout_ticket_choice_check
  check (
    checkout_ticket_choice is null
    or checkout_ticket_choice in ('single', 'double')
  );
