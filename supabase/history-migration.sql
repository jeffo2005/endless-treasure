-- Adds timestamped walk history to an existing Endless Treasury Supabase setup.
-- Run once in Supabase SQL Editor after deploying the updated app.

create table if not exists public.walk_history (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  title       text not null default 'Untitled walk',
  current_ref text,
  journey     jsonb not null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz not null default now()
);

create index if not exists walk_history_user_ended_idx
  on public.walk_history (user_id, ended_at desc);

alter table public.walk_history enable row level security;
grant usage on schema public to authenticated;
grant select, insert, delete on public.walk_history to authenticated;

drop policy if exists "read own walk history" on public.walk_history;
drop policy if exists "insert own walk history" on public.walk_history;
drop policy if exists "delete own walk history" on public.walk_history;

create policy "read own walk history" on public.walk_history
  for select using (auth.uid() = user_id);

create policy "insert own walk history" on public.walk_history
  for insert with check (auth.uid() = user_id);

create policy "delete own walk history" on public.walk_history
  for delete using (auth.uid() = user_id);
