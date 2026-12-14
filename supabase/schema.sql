-- Endless Treasure: account sync schema (Supabase / Postgres).
-- Run this in the SQL editor of a new Supabase project, then put the project
-- URL and anon key in js/cloud-config.js.

create table if not exists public.user_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  settings   jsonb not null default '{}'::jsonb,
  journey    jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_state enable row level security;

-- Supabase only applies its default grants when a table is created by its own
-- dashboard role. Tables made in the SQL editor still need explicit grants or
-- every request fails with "permission denied for table user_state".
grant usage on schema public to authenticated;
grant select, insert, update on public.user_state to authenticated;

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
grant select, insert, delete on public.walk_history to authenticated;

drop policy if exists "read own" on public.user_state;
drop policy if exists "insert own" on public.user_state;
drop policy if exists "update own" on public.user_state;
drop policy if exists "read own walk history" on public.walk_history;
drop policy if exists "insert own walk history" on public.walk_history;
drop policy if exists "delete own walk history" on public.walk_history;

create policy "read own" on public.user_state
  for select using (auth.uid() = user_id);

create policy "insert own" on public.user_state
  for insert with check (auth.uid() = user_id);

create policy "update own" on public.user_state
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "read own walk history" on public.walk_history
  for select using (auth.uid() = user_id);

create policy "insert own walk history" on public.walk_history
  for insert with check (auth.uid() = user_id);

create policy "delete own walk history" on public.walk_history
  for delete using (auth.uid() = user_id);
