-- Browser crowd light show for events. Crowd phones never query these tables.

alter table public.payment_campaigns
  add column if not exists theme_primary_color text not null default '#C0392B',
  add column if not exists theme_secondary_color text not null default '#1A1A2E',
  add column if not exists theme_accent_color text not null default '#F39C12';

create table if not exists public.light_show_sessions (
  payment_campaign_id uuid primary key references public.payment_campaigns (id) on delete cascade,
  status text not null default 'idle'
    check (status in ('idle', 'running', 'paused', 'blackout', 'ended')),
  mode text not null default 'preset'
    check (mode in ('preset', 'beat')),
  preset_type text not null default 'solid',
  colors jsonb not null default '["#C0392B","#1A1A2E","#F39C12"]'::jsonb,
  bpm numeric,
  beat_zero_server_ms bigint,
  start_server_ms bigint,
  epoch integer not null default 0,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.light_show_sessions enable row level security;

drop policy if exists "Organizers can read light_show_sessions" on public.light_show_sessions;
create policy "Organizers can read light_show_sessions"
  on public.light_show_sessions for select
  to authenticated
  using (
    exists (
      select 1
      from public.payment_campaigns c
      join public.payment_account_members m
        on m.payment_account_id = c.payment_account_id
      where c.id = light_show_sessions.payment_campaign_id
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

grant select on table public.light_show_sessions to authenticated;
grant select, insert, update, delete on table public.light_show_sessions to service_role;
