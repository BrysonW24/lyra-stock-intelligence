-- world-session-versions.sql - run by migrate-from-zero.sh after the migrations (167). As the service role: a close read
-- twice is one version, a rewritten one is two, and the first keeps its value and its time. A share adds none. A reader
-- can read them and write nothing. The closes are made up, and nothing is left behind.
begin;
-- Supabase gives its service role this by default. A database built from the migrations alone does not.
grant select, insert, update on public.world_sessions to service_role;
set local role service_role;

do $$
declare
  said text;
begin
  insert into public.world_sessions (symbol, session_date, close, timezone, read_at) values
    ('ZZ=F', '2026-12-18', 100, 'America/New_York', '2026-12-19T09:00:00Z'),
    ('ZZSHARE', '2026-12-18', 100, 'America/New_York', '2026-12-19T09:00:00Z');
  -- Read again with nothing changed, then rewritten, then read again: the recorder's own upsert.
  insert into public.world_sessions (symbol, session_date, close, timezone, read_at)
  values ('ZZ=F', '2026-12-18', 100, 'America/New_York', '2026-12-20T09:00:00Z')
  on conflict (symbol, session_date) do update set close = excluded.close, timezone = excluded.timezone, read_at = excluded.read_at;
  insert into public.world_sessions (symbol, session_date, close, timezone, read_at)
  values ('ZZ=F', '2026-12-18', 125, 'America/New_York', '2026-12-21T09:00:00Z')
  on conflict (symbol, session_date) do update set close = excluded.close, timezone = excluded.timezone, read_at = excluded.read_at;
  insert into public.world_sessions (symbol, session_date, close, timezone, read_at)
  values ('ZZ=F', '2026-12-18', 125, 'America/New_York', '2026-12-22T09:00:00Z')
  on conflict (symbol, session_date) do update set close = excluded.close, timezone = excluded.timezone, read_at = excluded.read_at;

  select string_agg(close::text || ' ' || to_char(read_at at time zone 'UTC', 'DD'), ', ' order by read_at) into said
  from public.world_session_versions where symbol = 'ZZ=F';
  if said is distinct from '100 19, 125 21' then raise exception 'the versions of a rewritten close are: %', said; end if;
  if exists (select 1 from public.world_session_versions where symbol = 'ZZSHARE') then raise exception 'a share was kept as a future'; end if;
end $$;

-- Applied a second time over a close already kept: nothing is added.
reset role;
\i supabase/migrations/167_world_session_versions.sql
do $$
begin
  if (select count(*) from public.world_session_versions where symbol = 'ZZ=F') <> 2 then
    raise exception 'applying migration 167 again added a version';
  end if;
  if not has_table_privilege('anon', 'public.world_session_versions', 'select') then raise exception 'a reader cannot read the versions'; end if;
  if has_table_privilege('anon', 'public.world_session_versions', 'insert, update, delete')
    or has_table_privilege('authenticated', 'public.world_session_versions', 'insert, update, delete') then
    raise exception 'a reader can write a version';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.world_session_versions'::regclass) then
    raise exception 'world_session_versions has no row level security';
  end if;
end $$;
rollback;
