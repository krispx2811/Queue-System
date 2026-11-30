-- Keeps voice recordings ("number 5", "Reception 1") so each is made only once.
-- Without this table the voice still works, but recordings are made again after
-- every restart. Safe to run more than once.
begin;
set local lock_timeout = '3s';

create table if not exists public.voice_clips (
  key text primary key,               -- fingerprint of voice, language and text
  rate integer not null,
  pcm text not null,                  -- 16-bit mono audio, base64
  created_at timestamptz not null default now()
);

-- No policies: only the server's service role can reach it.
alter table public.voice_clips enable row level security;
revoke all on public.voice_clips from anon, authenticated;
grant select, insert, update, delete on public.voice_clips to service_role;
commit;

notify pgrst, 'reload schema';
