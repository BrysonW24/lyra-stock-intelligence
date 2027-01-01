-- 166_ranking_factor_days.sql
-- The nine factors behind the company ranking, as they stood on the day each company was assessed. Without them a ranking
-- can only be tested on what the sources say now, which is not what Lyra knew then.
--
-- One row a company a day. Each list below holds nine entries, in the order src/lib/research/rank.ts weighs them:
--   technical, financial, funds, insiders, awards, chain, theme, news, downside
--
--   factor_values  -1 to 1, or null when there was none. Null is never nought
--   missing        why there is no value: not-read (the store did not answer), not-collected (it answered, and Lyra
--                  holds none), too-old, or not-applicable (the factor does not fit the company)
--   source_days    the day the source's figure was true. One that is too old keeps the day it was last true
--   public_days    the day the source made it public, or null when the source does not say
--   read_times     when Lyra read it, or null when that is not known
--   figures        the figures behind each value, before the companies were placed against each other
--   source_set     the source of each factor, kept once in ranking_source_sets
--   rules_version  the name of the factor rules and weights. It changes only when they do
--   app_version    the release that ran them
--   revision       0 is the assessment of the day. A correction is a new row with the next number, and says why
--   saved_at       when the row was written, always set here
--
-- ADD ONLY. A row is never changed or deleted, by hand or by a job. A first assessment can be saved only while its day is
-- recent, so one worked out later from newer figures can never pass for one kept then. A correction can come at any time,
-- and saved_at says when it did.
--
-- Research only: no page and no reader sees it. No policy: the server reads and writes it with the service role.
-- Size: scripts/ranking-factor-days.sql measures a month at 99 and at 600 companies on every run.
-- Idempotent + additive: no existing table or row is changed.
create table if not exists public.ranking_source_sets (
  id      integer generated always as identity primary key,
  sources text[] not null unique check (cardinality(sources) = 9 and array_position(sources, null) is null)
);

create table if not exists public.ranking_factor_days (
  saved_at      timestamptz not null default now(),
  day           date not null,
  source_set    integer not null references public.ranking_source_sets (id),
  revision      smallint not null default 0 check (revision >= 0),
  symbol        text not null check (symbol = upper(symbol) and char_length(symbol) between 1 and 20),
  rules_version text not null check (char_length(rules_version) between 1 and 60),
  app_version   text not null check (char_length(app_version) between 1 and 40),
  factor_values real[] not null check (cardinality(factor_values) = 9 and '-1'::real <= all (factor_values) and '1'::real >= all (factor_values)),
  missing       text[] not null check (cardinality(missing) = 9 and array_remove(missing, null) <@ array['not-read', 'not-collected', 'too-old', 'not-applicable']),
  source_days   date[] not null check (cardinality(source_days) = 9),
  public_days   date[] not null check (cardinality(public_days) = 9),
  read_times    timestamptz[] not null check (cardinality(read_times) = 9),
  figures       jsonb not null check (jsonb_typeof(figures) = 'object'),
  correction    text check (char_length(correction) between 1 and 200),
  primary key (day, symbol, revision),
  constraint ranking_factor_days_correction_says_why check ((revision = 0) = (correction is null))
);

alter table public.ranking_source_sets enable row level security;
alter table public.ranking_factor_days enable row level security;
revoke all on public.ranking_source_sets, public.ranking_factor_days from public, anon, authenticated, service_role;
grant select, insert on public.ranking_source_sets, public.ranking_factor_days to service_role;

create or replace function public.ranking_days_add_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is add only: a saved assessment is never changed or deleted', tg_table_name;
end;
$$;

-- Every row, however it arrives: the time is the database's, and each of the nine places agrees with itself.
create or replace function public.ranking_factor_days_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  place record;
begin
  new.saved_at := now();
  for place in
    select *
    from unnest(new.factor_values, new.missing, new.source_days, new.public_days, new.read_times)
      with ordinality as given(value, missing, source_day, public_day, read_at, spot)
  loop
    if (place.value is null) <> (place.missing is not null) then
      raise exception 'ranking_factor_days: % factor % needs a value or a reason for having none, and only one', new.symbol, place.spot;
    end if;
    if place.value is not null and place.source_day is null then
      raise exception 'ranking_factor_days: % factor % has a value and no day', new.symbol, place.spot;
    end if;
    -- A market east of New York can be a day ahead of it. Any later, and it was not known on the day.
    if place.source_day > new.day + 1 or place.public_day > new.day + 1 or place.read_at > new.saved_at + interval '5 minutes' then
      raise exception 'ranking_factor_days: % factor % is dated after the assessment', new.symbol, place.spot;
    end if;
  end loop;
  return new;
end;
$$;

revoke execute on function public.ranking_days_add_only() from public, anon, authenticated;
revoke execute on function public.ranking_factor_days_check() from public, anon, authenticated;

drop trigger if exists ranking_factor_days_check on public.ranking_factor_days;
create trigger ranking_factor_days_check
  before insert on public.ranking_factor_days
  for each row execute function public.ranking_factor_days_check();

drop trigger if exists ranking_factor_days_no_change on public.ranking_factor_days;
create trigger ranking_factor_days_no_change
  before update or delete on public.ranking_factor_days
  for each row execute function public.ranking_days_add_only();

drop trigger if exists ranking_factor_days_no_truncate on public.ranking_factor_days;
create trigger ranking_factor_days_no_truncate
  before truncate on public.ranking_factor_days
  for each statement execute function public.ranking_days_add_only();

drop trigger if exists ranking_source_sets_no_change on public.ranking_source_sets;
create trigger ranking_source_sets_no_change
  before update or delete on public.ranking_source_sets
  for each row execute function public.ranking_days_add_only();

drop trigger if exists ranking_source_sets_no_truncate on public.ranking_source_sets;
create trigger ranking_source_sets_no_truncate
  before truncate on public.ranking_source_sets
  for each statement execute function public.ranking_days_add_only();

-- Saves one day's assessment, whole or not at all, and returns how many companies were added. `companies` is a list of
-- {symbol, factor_values, missing, source_days, public_days, read_times, figures, sources}. A company the day already
-- holds is left as it was, unless `why_corrected` is given: then every company in the list gets its next revision.
create or replace function public.save_ranking_factor_day(assessed_on date, rules text, app text, companies jsonb, why_corrected text default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  wrong text;
  added integer;
begin
  -- Three days cover a run that is late or tried again after a weekend.
  if assessed_on is null or assessed_on > today or (why_corrected is null and assessed_on < today - 3) then
    raise exception 'save_ranking_factor_day: % is not a recent day in New York', assessed_on;
  end if;

  select given.symbol into wrong
  from jsonb_to_recordset(companies) as given(symbol text)
  group by given.symbol
  having count(*) > 1
  limit 1;
  if found then raise exception 'save_ranking_factor_day: % is given twice', wrong; end if;

  if why_corrected is not null then
    select given.symbol into wrong
    from jsonb_to_recordset(companies) as given(symbol text)
    where not exists (select 1 from public.ranking_factor_days as kept where kept.day = assessed_on and kept.symbol = given.symbol)
    limit 1;
    if found then raise exception 'save_ranking_factor_day: % has no assessment on % to correct', wrong, assessed_on; end if;
  end if;

  insert into public.ranking_source_sets (sources)
  select distinct given.sources from jsonb_to_recordset(companies) as given(sources text[])
  on conflict (sources) do nothing;

  insert into public.ranking_factor_days (
    day, source_set, revision, symbol, rules_version, app_version,
    factor_values, missing, source_days, public_days, read_times, figures, correction
  )
  select
    assessed_on,
    (select origin.id from public.ranking_source_sets as origin where origin.sources = given.sources),
    case when why_corrected is null then 0
      else (select max(kept.revision) + 1 from public.ranking_factor_days as kept where kept.day = assessed_on and kept.symbol = given.symbol) end,
    given.symbol, rules, app,
    given.factor_values, given.missing, given.source_days, given.public_days, given.read_times, given.figures, why_corrected
  from jsonb_to_recordset(companies) as given(
    symbol text, factor_values real[], missing text[], source_days date[], public_days date[], read_times timestamptz[], figures jsonb, sources text[]
  )
  order by given.symbol
  on conflict (day, symbol, revision) do nothing;
  get diagnostics added = row_count;

  if why_corrected is not null and added <> jsonb_array_length(companies) then
    raise exception 'save_ranking_factor_day: another correction was saved at the same moment';
  end if;
  return added;
end;
$$;

revoke execute on function public.save_ranking_factor_day(date, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.save_ranking_factor_day(date, text, text, jsonb, text) to service_role;
