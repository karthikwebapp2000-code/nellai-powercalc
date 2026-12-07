-- Run in Supabase SQL Editor. Enable Row Level Security and restrict every row to its owner.
create table if not exists public.calculations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint calculations_payload_is_object check (jsonb_typeof(payload) = 'object')
);

create index if not exists calculations_user_created_idx
  on public.calculations (user_id, created_at desc);

alter table public.calculations enable row level security;

create policy "Users can read their own calculations"
  on public.calculations for select
  using (auth.uid() = user_id);

create policy "Users can insert their own calculations"
  on public.calculations for insert
  with check (auth.uid() = user_id);

create policy "Users can delete their own calculations"
  on public.calculations for delete
  using (auth.uid() = user_id);
