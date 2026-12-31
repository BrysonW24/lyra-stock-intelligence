-- 167_world_session_versions.sql
-- What a future's close was before it was rewritten. world_sessions (063) holds one row a session and the recorder
-- writes the last week again each run, so a corrected close replaces the first one, and an unchanged close still gets a
-- newer read_at. An earlier view of a price then has nothing to show.
--
-- One row each time a close is first read or read as something different, with when that was. An unchanged close adds
-- none. Futures only ('%=F'): the prices the commodity pages show, and never restated for a split.
--
-- The rows there today are copied in with the read_at they have now. Closes replaced before this is applied are gone,
-- and nothing here makes one up.
-- Size: 8 futures x 260 sessions, about 2,100 rows a year and under 1 MB with the key. Kept.
-- Until this is applied the app reads world_sessions, as before. Idempotent + additive: no existing row is changed.
create table if not exists public.world_session_versions (
  symbol text not null,
  session_date date not null,
  -- When this close was first read, not when it was last confirmed.
  read_at timestamptz not null,
  close numeric not null check (close > 0),
  timezone text not null,
  primary key (symbol, session_date, read_at)
);

alter table public.world_session_versions enable row level security;
revoke all on public.world_session_versions from public, anon, authenticated;
grant select on public.world_session_versions to anon, authenticated;
grant select, insert on public.world_session_versions to service_role;
-- The same public market facts as world_sessions: anyone may read, and there is no write policy.
drop policy if exists world_session_versions_read on public.world_session_versions;
create policy world_session_versions_read on public.world_session_versions for select to anon, authenticated using (true);

create or replace function public.keep_world_session_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  newest public.world_session_versions%rowtype;
begin
  select * into newest from public.world_session_versions
  where symbol = new.symbol and session_date = new.session_date
  order by read_at desc limit 1;
  if not found or newest.close <> new.close or newest.timezone <> new.timezone then
    insert into public.world_session_versions (symbol, session_date, read_at, close, timezone)
    values (new.symbol, new.session_date, new.read_at, new.close, new.timezone)
    on conflict (symbol, session_date, read_at) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function public.keep_world_session_version() from public, anon, authenticated;
grant execute on function public.keep_world_session_version() to service_role;

drop trigger if exists keep_world_session_version on public.world_sessions;
create trigger keep_world_session_version
  after insert or update on public.world_sessions
  for each row when (new.symbol like '%=F')
  execute function public.keep_world_session_version();

insert into public.world_session_versions (symbol, session_date, read_at, close, timezone)
select one.symbol, one.session_date, one.read_at, one.close, one.timezone
from public.world_sessions as one
where one.symbol like '%=F'
  and not exists (
    select 1 from public.world_session_versions as kept
    where kept.symbol = one.symbol and kept.session_date = one.session_date
  );
