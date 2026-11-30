-- Optional clean-up, NOT applied automatically. Run in the Supabase SQL Editor
-- after the new version of the server is live. Safe to run more than once.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. The browser never talks to the database, so its roles need no rights at
--    all. Row level security already hides every row; this is a second lock
--    (RLS does not cover TRUNCATE, for example).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

-- 2. Column the original schema file added but this database never received.
alter table public.tickets add column if not exists forced_counter_id integer;

-- 3. The old server inserted the same audit entries again and again. Keep the
--    first copy of each.
delete from public.audit_log
where id in (
  select id
  from (
    select id, row_number() over (partition by ts, action, actor, details order by id) as copy
    from public.audit_log
  ) numbered
  where copy > 1
);

-- 4. Indexes nothing uses. The server reads whole tables by primary key and
--    these tables stay small, so they only slow down writes.
drop index if exists public.tickets_status_idx;
drop index if exists public.tickets_category_idx;
drop index if exists public.tickets_counter_idx;
drop index if exists public.tickets_created_idx;
drop index if exists public.shifts_op_idx;

commit;

notify pgrst, 'reload schema';
