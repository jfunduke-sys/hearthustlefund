-- Keep combined names for receipts and older clients, and store first/last
-- so organizers can sort, search, and export payment campaign records.

alter table public.payment_campaign_participants
  add column if not exists first_name text,
  add column if not exists last_name text;

alter table public.program_bills
  add column if not exists student_first_name text,
  add column if not exists student_last_name text,
  add column if not exists payer_first_name text,
  add column if not exists payer_last_name text;

alter table public.program_payments
  add column if not exists student_first_name text,
  add column if not exists student_last_name text,
  add column if not exists payer_first_name text,
  add column if not exists payer_last_name text;

update public.payment_campaign_participants
set
  first_name = coalesce(
    nullif(trim(first_name), ''),
    split_part(regexp_replace(trim(full_name), '\s+', ' ', 'g'), ' ', 1)
  ),
  last_name = coalesce(
    nullif(trim(last_name), ''),
    nullif(
      trim(
        substr(
          regexp_replace(trim(full_name), '\s+', ' ', 'g'),
          length(split_part(regexp_replace(trim(full_name), '\s+', ' ', 'g'), ' ', 1)) + 1
        )
      ),
      ''
    )
  )
where full_name is not null;

update public.program_bills
set
  student_first_name = coalesce(
    nullif(trim(student_first_name), ''),
    split_part(regexp_replace(trim(student_name), '\s+', ' ', 'g'), ' ', 1)
  ),
  student_last_name = coalesce(
    nullif(trim(student_last_name), ''),
    nullif(
      trim(
        substr(
          regexp_replace(trim(student_name), '\s+', ' ', 'g'),
          length(split_part(regexp_replace(trim(student_name), '\s+', ' ', 'g'), ' ', 1)) + 1
        )
      ),
      ''
    )
  )
where student_name is not null and trim(student_name) <> '';

update public.program_bills
set
  payer_first_name = coalesce(
    nullif(trim(payer_first_name), ''),
    split_part(regexp_replace(trim(payer_name), '\s+', ' ', 'g'), ' ', 1)
  ),
  payer_last_name = coalesce(
    nullif(trim(payer_last_name), ''),
    nullif(
      trim(
        substr(
          regexp_replace(trim(payer_name), '\s+', ' ', 'g'),
          length(split_part(regexp_replace(trim(payer_name), '\s+', ' ', 'g'), ' ', 1)) + 1
        )
      ),
      ''
    )
  )
where payer_name is not null and trim(payer_name) <> '';

update public.program_payments
set
  student_first_name = coalesce(
    nullif(trim(student_first_name), ''),
    split_part(regexp_replace(trim(student_name), '\s+', ' ', 'g'), ' ', 1)
  ),
  student_last_name = coalesce(
    nullif(trim(student_last_name), ''),
    nullif(
      trim(
        substr(
          regexp_replace(trim(student_name), '\s+', ' ', 'g'),
          length(split_part(regexp_replace(trim(student_name), '\s+', ' ', 'g'), ' ', 1)) + 1
        )
      ),
      ''
    )
  )
where student_name is not null and trim(student_name) <> '';

update public.program_payments
set
  payer_first_name = coalesce(
    nullif(trim(payer_first_name), ''),
    split_part(regexp_replace(trim(payer_name), '\s+', ' ', 'g'), ' ', 1)
  ),
  payer_last_name = coalesce(
    nullif(trim(payer_last_name), ''),
    nullif(
      trim(
        substr(
          regexp_replace(trim(payer_name), '\s+', ' ', 'g'),
          length(split_part(regexp_replace(trim(payer_name), '\s+', ' ', 'g'), ' ', 1)) + 1
        )
      ),
      ''
    )
  )
where payer_name is not null and trim(payer_name) <> '';

create index if not exists idx_payment_campaign_participants_last_name
  on public.payment_campaign_participants (payment_campaign_id, last_name, first_name);

create index if not exists idx_program_payments_payer_last_name
  on public.program_payments (payment_campaign_id, payer_last_name, payer_first_name);
