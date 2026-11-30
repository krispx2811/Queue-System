-- Keeps a free Supabase project from being paused for inactivity: the server
-- updates this one row a few times a day. Safe to run more than once.
begin;
set local lock_timeout = '3s';

create table if not exists public.keep_alive (
  id smallint primary key default 1 check (id = 1), -- only ever one row
  pinged_at timestamptz not null default now()
);

-- No policies: only the server's service role can reach it.
alter table public.keep_alive enable row level security;
revoke all on public.keep_alive from anon, authenticated;
grant select, insert, update on public.keep_alive to service_role;

insert into public.keep_alive (id) values (1) on conflict (id) do nothing;
commit;

notify pgrst, 'reload schema';
