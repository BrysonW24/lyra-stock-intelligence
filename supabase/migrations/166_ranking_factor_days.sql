-- 166_ranking_factor_days.sql
-- The nine factors behind the company ranking, as they stood on the day each company was assessed. Without them a ranking
-- can only be tested on what the sources say now, which is not what Lyra knew then.
--
-- One row a company, a day and a factor, and always all nine for a company:
--   value        -1 to 1, or null when there was none
--   source_day   the source's own day for it. A null that is too old keeps the day it was last true
--   missing      why there is no value: not-read (the store did not answer), not-collected (it answered, and Lyra holds
--                none), too-old, or not-applicable (the factor does not fit the company)
--   code_version the app version that worked it out
--   saved_at     when the row was written
--
-- ADD ONLY. A row is never changed or deleted, by hand or by a job, and the first assessment of a day stands. A day can be
-- saved only while it is still recent, so a day worked out later from today's figures can never pass for one kept then.
--
-- Research only: no page and no reader sees it. No policy: the server reads and writes it with the service role.
-- Size: scripts/ranking-factor-days.sql measures a month at 99 and at 600 companies on every run.
-- Idempotent + additive: no existing table or row is changed.
create table if not exists public.ranking_factor_days (
  saved_at     timestamptz not null default now(),
  day          date not null,
  source_day   date,
  value        real,
  symbol       text not null check (symbol = upper(symbol) and char_length(symbol) between 1 and 20),
  factor       text not null check (factor in ('technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside')),
  missing      text check (missing in ('not-read', 'not-collected', 'too-old', 'not-applicable')),
  code_version text not null check (char_length(code_version) between 1 and 40),
  primary key (day, symbol, factor),
  constraint ranking_factor_days_value_in_range check (value between -1 and 1),
  constraint ranking_factor_days_value_or_reason check ((value is null) = (missing is not null)),
  constraint ranking_factor_days_value_is_dated check (value is null or source_day is not null),
  -- A market east of New York can be a day ahead of it. Any later, and the figure was not known on the day.
  constraint ranking_factor_days_known_by_then check (source_day <= day + 1)
);

alter table public.ranking_factor_days enable row level security;
revoke all on public.ranking_factor_days from public, anon, authenticated, service_role;
grant select, insert on public.ranking_factor_days to service_role;

create or replace function public.ranking_factor_days_add_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'ranking_factor_days is add only: a saved assessment is never changed or deleted';
end;
$$;

revoke execute on function public.ranking_factor_days_add_only() from public, anon, authenticated;

drop trigger if exists ranking_factor_days_no_change on public.ranking_factor_days;
create trigger ranking_factor_days_no_change
  before update or delete on public.ranking_factor_days
  for each row execute function public.ranking_factor_days_add_only();

drop trigger if exists ranking_factor_days_no_truncate on public.ranking_factor_days;
create trigger ranking_factor_days_no_truncate
  before truncate on public.ranking_factor_days
  for each statement execute function public.ranking_factor_days_add_only();

-- Saves one day's assessment, whole or not at all, and returns how many companies were added. `readings` is a list of
-- {symbol, factor, value, source_day, missing}. A company already saved for the day is left as it was.
create or replace function public.save_ranking_factor_day(assessed_on date, version text, readings jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  short text;
  added integer;
begin
  -- Three days cover a run that is late or tried again after a weekend.
  if assessed_on is null or assessed_on > today or assessed_on < today - 3 then
    raise exception 'save_ranking_factor_day: % is not a recent day in New York', assessed_on;
  end if;

  select given.symbol into short
  from jsonb_to_recordset(readings) as given(symbol text, factor text)
  group by given.symbol
  having count(*) <> 9 or count(distinct given.factor) <> 9
  limit 1;
  if found then
    raise exception 'save_ranking_factor_day: % does not have each of the nine factors once', coalesce(short, 'a company with no symbol');
  end if;

  with saved as (
    insert into public.ranking_factor_days (day, source_day, value, symbol, factor, missing, code_version)
    select assessed_on, given.source_day, given.value, given.symbol, given.factor, given.missing, version
    from jsonb_to_recordset(readings) as given(symbol text, factor text, value real, source_day date, missing text)
    order by given.symbol, given.factor
    on conflict (day, symbol, factor) do nothing
    returning symbol
  )
  select count(distinct saved.symbol)::integer into added from saved;
  return added;
end;
$$;

revoke execute on function public.save_ranking_factor_day(date, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_ranking_factor_day(date, text, jsonb) to service_role;
