-- 168_radar_score_days.sql
-- The score Radar's list is ordered by, for every name it lists, after each New York session. Radar works that score out
-- when a page is opened and keeps none of it, so without this a past list can only be worked out again from prices the
-- source may have changed since.
--
-- One row a name a session:
--   day          the New York session the list was for
--   score        0 to 100 and whole, as the list shows and sorts it. Null when the name had none for that session
--   missing      why there is none: no-score (its prices could not be read, or were too few) or behind (its newest
--                finished close is of an earlier session)
--   scored_day   the session the score was made from. An ASX name closed that day keeps its own last session
--   app_version  the release that worked it out
--   saved_at     when the row was written, by the database's clock. A score filled later has its own time
--
-- A PAST LIST is one query: every row of the day, `order by score desc nulls last, symbol collate "C"`. The rows with no
-- score are the names it could not rank, so the count of names is there too.
--
-- A SCORE IS NEVER CHANGED OR DELETED. A row with none can be filled once, by a later run for the same session. Only a
-- recent session can be saved, so a score worked out much later can never pass for one kept then.
--
-- Research only, and the same for everyone: nothing about a reader. No policy: the server reads and writes it with the
-- service role. Size: about 110 bytes a row with its key, so about 3 MB a year for 99 names. Kept.
-- Until this is applied the job says so and carries on. Idempotent + additive: no existing table or row is changed.
create table if not exists public.radar_score_days (
  day         date not null,
  symbol      text not null check (symbol = upper(symbol) and char_length(symbol) between 1 and 20),
  score       smallint check (score between 0 and 100),
  missing     text check (missing in ('no-score', 'behind')),
  scored_day  date check (scored_day <= day),
  app_version text not null check (char_length(app_version) between 1 and 40),
  saved_at    timestamptz not null default now(),
  primary key (day, symbol),
  constraint radar_score_days_score_or_reason check ((score is null) = (missing is not null)),
  constraint radar_score_days_score_has_a_day check (score is null or scored_day is not null)
);

alter table public.radar_score_days enable row level security;
revoke all on public.radar_score_days from public, anon, authenticated, service_role;
grant select, insert, update on public.radar_score_days to service_role;

create or replace function public.radar_score_days_keep()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'radar_score_days: a saved list is never deleted';
  end if;
  if tg_op = 'UPDATE' and (old.score is not null or new.score is null or new.day <> old.day or new.symbol <> old.symbol) then
    raise exception 'radar_score_days: a saved score is never changed';
  end if;
  -- A score filled later says so.
  if tg_op = 'UPDATE' then new.saved_at := now(); end if;
  return new;
end;
$$;

revoke execute on function public.radar_score_days_keep() from public, anon, authenticated;

drop trigger if exists radar_score_days_keep on public.radar_score_days;
create trigger radar_score_days_keep
  before update or delete on public.radar_score_days
  for each row execute function public.radar_score_days_keep();

drop trigger if exists radar_score_days_keep_all on public.radar_score_days;
create trigger radar_score_days_keep_all
  before truncate on public.radar_score_days
  for each statement execute function public.radar_score_days_keep();

-- Saves one session's list, whole or not at all, and returns how many rows were added or filled. `names` is a list of
-- {symbol, score, missing, scored_day}. A name the session already has a score for is left as it was.
create or replace function public.save_radar_score_day(session_day date, app text, names jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  written integer;
begin
  -- Four days cover a run that is late after a long weekend.
  if session_day is null or session_day > today or session_day < today - 4 then
    raise exception 'save_radar_score_day: % is not a recent session', session_day;
  end if;
  insert into public.radar_score_days as kept (day, symbol, score, missing, scored_day, app_version)
  select session_day, given.symbol, given.score, given.missing, given.scored_day, app
  from jsonb_to_recordset(names) as given(symbol text, score smallint, missing text, scored_day date)
  order by given.symbol
  on conflict (day, symbol) do update
    set score = excluded.score, missing = excluded.missing, scored_day = excluded.scored_day, app_version = excluded.app_version
    where kept.score is null and excluded.score is not null;
  get diagnostics written = row_count;
  return written;
end;
$$;

revoke execute on function public.save_radar_score_day(date, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_radar_score_day(date, text, jsonb) to service_role;
