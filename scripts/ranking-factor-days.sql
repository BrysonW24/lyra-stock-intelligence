-- ranking-factor-days.sql - run by migrate-from-zero.sh after the migrations (166).
-- An assessment is saved whole or not at all, the first of a day stands, a saved row can't be changed or deleted by
-- anybody, a day long past can't be written, and no reader, signed in or not, can read or write one. It then measures what
-- a month takes. Every company is made up, and everything here is rolled back.

set client_min_messages = notice;

begin;

create function pg_temp.reading(symbol text, value real default 0.5, missing text default null, source_day date default (now() at time zone 'America/New_York')::date)
returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('symbol', symbol, 'factor', factor, 'value', value, 'source_day', source_day, 'missing', missing))
  from unnest(array['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside']) as factor
$$;

create function pg_temp.refused(what text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    -- Refused for a rule of the table or the save itself, not for a mistake in this script.
    if sqlstate not in ('P0001', '23514', '23502', '42501') then raise; end if;
    return;
  end;
  raise exception '% was allowed', what;
end;
$$;

grant execute on function pg_temp.reading(text, real, text, date), pg_temp.refused(text, text) to service_role;

-- Who can reach it.
do $$
declare
  reader text;
  save constant text := 'public.save_ranking_factor_day(date, text, jsonb)';
begin
  foreach reader in array array['anon', 'authenticated'] loop
    if has_table_privilege(reader, 'public.ranking_factor_days', 'select, insert, update, delete, truncate') then
      raise exception '% can reach ranking_factor_days', reader;
    end if;
    if has_function_privilege(reader, save, 'execute') then raise exception '% can run %', reader, save; end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.ranking_factor_days'::regclass) then
    raise exception 'row level security is off on ranking_factor_days';
  end if;
  if not has_function_privilege('service_role', save, 'execute') then raise exception 'the job cannot run %', save; end if;
  if has_table_privilege('service_role', 'public.ranking_factor_days', 'update, delete, truncate') then
    raise exception 'the job can change or delete a saved assessment';
  end if;
end;
$$;

-- As the job.
set local role service_role;

do $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  added integer;
begin
  added := public.save_ranking_factor_day(today, 'v1', pg_temp.reading('ZZONE') || pg_temp.reading('ZZNONE', null, 'not-read', null));
  if added <> 2 then raise exception 'two companies should be added, not %', added; end if;
  if (select count(*) from public.ranking_factor_days where symbol = 'ZZONE' and value = 0.5 and missing is null and source_day = today and code_version = 'v1') <> 9 then
    raise exception 'a company was not saved as given';
  end if;
  if (select count(*) from public.ranking_factor_days where symbol = 'ZZNONE' and value is null and missing = 'not-read' and source_day is null) <> 9 then
    raise exception 'a missing factor lost its reason';
  end if;

  if exists (select 1 from public.ranking_factor_days where symbol like 'ZZ%' and saved_at is distinct from now()) then raise exception 'a row does not say when it was written'; end if;

  -- A second run the same day adds the company it lacked and leaves the first as it was.
  added := public.save_ranking_factor_day(today, 'v2', pg_temp.reading('ZZONE', -1) || pg_temp.reading('ZZTWO', 0));
  if added <> 1 then raise exception 'one new company should be added, not %', added; end if;
  if exists (select 1 from public.ranking_factor_days where symbol = 'ZZONE' and (value <> 0.5 or code_version <> 'v1')) then
    raise exception 'a second run changed the first assessment of the day';
  end if;
  if (select count(*) from public.ranking_factor_days where symbol = 'ZZTWO' and value = 0 and missing is null) <> 9 then
    raise exception 'a measured nought was not kept as nought';
  end if;

  if public.save_ranking_factor_day(today - 3, 'v1', pg_temp.reading('ZZLATE', 0.5, null, today - 3)) <> 1 then raise exception 'a late run was not saved'; end if;
  if public.save_ranking_factor_day(today, 'v1', pg_temp.reading('ZZEAST', 0.5, null, today + 1)) <> 1 then raise exception 'a market a day ahead was refused'; end if;
end;
$$;

select pg_temp.refused(what, format('select public.save_ranking_factor_day((now() at time zone ''America/New_York'')::date + %s, %L, %L)', ahead, version, readings))
from (values
  ('a day four days old', -4, 'v1', pg_temp.reading('ZZBAD', 0.5, null, date '2026-01-02')),
  ('a day still to come', 1, 'v1', pg_temp.reading('ZZBAD')),
  ('a company with eight factors', 0, 'v1', pg_temp.reading('ZZBAD') - 0),
  ('a factor given twice', 0, 'v1', (pg_temp.reading('ZZBAD') - 0) || jsonb_build_array(pg_temp.reading('ZZBAD') -> 1)),
  ('a value with no day', 0, 'v1', pg_temp.reading('ZZBAD', 0.5, null, null)),
  ('no value and no reason', 0, 'v1', pg_temp.reading('ZZBAD', null, null)),
  ('a value with a reason for having none', 0, 'v1', pg_temp.reading('ZZBAD', 0.5, 'too-old')),
  ('a reason nobody listed', 0, 'v1', pg_temp.reading('ZZBAD', null, 'unsure')),
  ('a value over 1', 0, 'v1', pg_temp.reading('ZZBAD', 1.01)),
  ('a figure from after the day', 0, 'v1', pg_temp.reading('ZZBAD', 0.5, null, (now() at time zone 'America/New_York')::date + 2)),
  ('an assessment with no version', 0, '', pg_temp.reading('ZZBAD')),
  ('one bad company among good ones', 0, 'v1', pg_temp.reading('ZZBAD') || pg_temp.reading('ZZWORSE', 2))
) as wrong(what, ahead, version, readings);

select pg_temp.refused('the job changing a row', 'update public.ranking_factor_days set value = 0');
select pg_temp.refused('the job deleting a row', 'delete from public.ranking_factor_days');

reset role;

-- As the owner of the table, whom no grant stops.
select pg_temp.refused('the owner changing a row', 'update public.ranking_factor_days set value = 0');
select pg_temp.refused('the owner deleting a row', 'delete from public.ranking_factor_days');
select pg_temp.refused('the owner emptying the table', 'truncate public.ranking_factor_days');

do $$
begin
  if exists (select 1 from public.ranking_factor_days where symbol in ('ZZBAD', 'ZZWORSE')) then raise exception 'part of a refused assessment was saved'; end if;
end;
$$;

-- What a month takes: 22 weekdays of saves, laid down a day at a time after the newest, as the job does, a quarter of the factors missing.
do $$
declare
  companies integer;
  before bigint;
  mb numeric;
begin
  foreach companies in array array[99, 600] loop
    before := pg_total_relation_size('public.ranking_factor_days');
    for back in 1..22 loop
      insert into public.ranking_factor_days (day, source_day, value, symbol, factor, missing, code_version)
      select date '2040-01-01' + companies + back, date '2040-01-01' + companies, case when n % 4 = 0 then null else 0.123 end,
        'Z' || lpad(n::text, 4, '0'), factor, case when n % 4 = 0 then 'not-collected' end, '0.1189.5'
      from generate_series(1, companies) as n
      cross join unnest(array['awards', 'chain', 'downside', 'financial', 'funds', 'insiders', 'news', 'technical', 'theme']) as factor
      order by n, factor;
    end loop;
    mb := round((pg_total_relation_size('public.ranking_factor_days') - before) / 1048576.0, 2);
    raise notice 'ranking_factor_days: a month at % companies takes % MB', companies, mb;
    if companies = 99 and mb > 3 then raise exception 'a month at 99 companies takes % MB, over the 3 MB agreed', mb; end if;
  end loop;
end;
$$;

rollback;
