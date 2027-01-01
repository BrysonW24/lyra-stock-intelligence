-- ranking-factor-days.sql - run by migrate-from-zero.sh after the migrations (166).
-- An assessment is saved whole or not at all, the first of a day stands, a correction is a new row, a saved row can't be
-- changed or deleted by anybody, the written time is the database's, and no reader, signed in or not, can read or write
-- one. It then measures what a month takes. Every company is made up, and everything here is rolled back.

set client_min_messages = notice;

begin;

-- One company as the job sends it: the same value in all nine places, unless a test changes a part of it.
create function pg_temp.company(symbol text, value real default 0.5, changes jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'symbol', symbol,
    'factor_values', to_jsonb(array_fill(value, array[9])),
    'missing', to_jsonb(array_fill(case when value is null then 'not-read' end, array[9])),
    'source_days', to_jsonb(array_fill(case when value is not null then (now() at time zone 'America/New_York')::date end, array[9])),
    'public_days', to_jsonb(array_fill(null::date, array[9])),
    'read_times', to_jsonb(array_fill(now(), array[9])),
    'figures', '{"technical": {"score": 61.5}}'::jsonb,
    'sources', to_jsonb(array_fill('Made-up source'::text, array[9]))
  ) || changes
$$;

create function pg_temp.nine(one anyelement) returns jsonb language sql as $$ select to_jsonb(array_fill(one, array[9])) $$;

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

grant execute on function pg_temp.company(text, real, jsonb), pg_temp.nine(anyelement), pg_temp.refused(text, text) to service_role;

-- Who can reach it.
do $$
declare
  reader text;
  kept text;
  save constant text := 'public.save_ranking_factor_day(date, text, text, jsonb, text)';
begin
  foreach kept in array array['public.ranking_factor_days', 'public.ranking_source_sets'] loop
    foreach reader in array array['anon', 'authenticated'] loop
      if has_table_privilege(reader, kept, 'select, insert, update, delete, truncate') then raise exception '% can reach %', reader, kept; end if;
      if has_function_privilege(reader, save, 'execute') then raise exception '% can run %', reader, save; end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid = kept::regclass) then raise exception 'row level security is off on %', kept; end if;
    if has_table_privilege('service_role', kept, 'update, delete, truncate') then raise exception 'the job can change or delete a row of %', kept; end if;
  end loop;
  if not has_function_privilege('service_role', save, 'execute') then raise exception 'the job cannot run %', save; end if;
end;
$$;

-- As the job.
set local role service_role;

do $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  added integer;
  kept record;
begin
  added := public.save_ranking_factor_day(today, 'rules-1', 'v1', jsonb_build_array(pg_temp.company('ZZONE'), pg_temp.company('ZZNONE', null)));
  if added <> 2 then raise exception 'two companies should be added, not %', added; end if;
  select * into kept from public.ranking_factor_days where symbol = 'ZZONE';
  if kept.factor_values <> array_fill(0.5::real, array[9]) or kept.source_days <> array_fill(today, array[9]) or kept.read_times <> array_fill(now(), array[9])
    or kept.figures -> 'technical' ->> 'score' <> '61.5' or kept.rules_version <> 'rules-1' or kept.app_version <> 'v1' or kept.revision <> 0 or kept.saved_at <> now() then
    raise exception 'a company was not saved as given: %', kept;
  end if;
  select * into kept from public.ranking_factor_days where symbol = 'ZZNONE';
  if num_nonnulls(variadic kept.factor_values) <> 0 or kept.missing <> array_fill('not-read'::text, array[9]) then
    raise exception 'a company with no values lost its reasons: %', kept;
  end if;

  -- A second run the same day adds the company it lacked and leaves the first as it was.
  added := public.save_ranking_factor_day(today, 'rules-2', 'v2', jsonb_build_array(pg_temp.company('ZZONE', -1), pg_temp.company('ZZTWO', 0)));
  if added <> 1 then raise exception 'one new company should be added, not %', added; end if;
  if (select count(*) from public.ranking_factor_days where symbol = 'ZZONE' and factor_values[1] = 0.5 and rules_version = 'rules-1') <> 1
    or (select count(*) from public.ranking_factor_days where symbol = 'ZZONE') <> 1 then
    raise exception 'a second run changed the first assessment of the day';
  end if;
  if (select factor_values from public.ranking_factor_days where symbol = 'ZZTWO') is distinct from array_fill(0::real, array[9]) then
    raise exception 'a measured nought was not kept as nought';
  end if;
  if (select count(*) from public.ranking_source_sets where sources[1] = 'Made-up source') <> 1 then raise exception 'the same sources were kept more than once'; end if;

  -- A correction is a new row that says why, and the first stays.
  added := public.save_ranking_factor_day(today, 'rules-1', 'v1', jsonb_build_array(pg_temp.company('ZZONE', 0.25)), 'made-up reason');
  added := added + public.save_ranking_factor_day(today, 'rules-1', 'v1', jsonb_build_array(pg_temp.company('ZZONE', 0.75)), 'made-up reason');
  if added <> 2 or (select array_agg(factor_values[1] order by revision) from public.ranking_factor_days where symbol = 'ZZONE') <> array[0.5, 0.25, 0.75]::real[] then
    raise exception 'two corrections should follow the first assessment';
  end if;

  if public.save_ranking_factor_day(today - 3, 'rules-1', 'v1', jsonb_build_array(pg_temp.company('ZZLATE', null))) <> 1 then raise exception 'a late run was not saved'; end if;
  if public.save_ranking_factor_day(today, 'rules-1', 'v1', jsonb_build_array(pg_temp.company('ZZEAST', 0.5, jsonb_build_object('source_days', pg_temp.nine(today + 1))))) <> 1 then
    raise exception 'a market a day ahead was refused';
  end if;

  -- A row put in directly can't bring its own time.
  insert into public.ranking_factor_days (saved_at, day, source_set, symbol, rules_version, app_version, factor_values, missing, source_days, public_days, read_times, figures)
  select timestamptz '2020-01-01', today, source_set, 'ZZTIME', rules_version, app_version, factor_values, missing, source_days, public_days, read_times, figures
  from public.ranking_factor_days where symbol = 'ZZTWO';
  if (select saved_at from public.ranking_factor_days where symbol = 'ZZTIME') <> now() then raise exception 'a row brought its own written time'; end if;
end;
$$;

select pg_temp.refused(what, format('select public.save_ranking_factor_day((now() at time zone ''America/New_York'')::date + %s, %L, ''v1'', %L, %L)', ahead, rules, companies, why))
from (values
  ('a day four days old', -4, 'r', jsonb_build_array(pg_temp.company('ZZBAD', null)), null),
  ('a day still to come', 1, 'r', jsonb_build_array(pg_temp.company('ZZBAD')), null),
  ('a company given twice', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD'), pg_temp.company('ZZBAD')), null),
  ('a company with no symbol', 0, 'r', jsonb_build_array(pg_temp.company(null)), null),
  ('a company with eight factors', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 0.5, '{"factor_values": [0, 0, 0, 0, 0, 0, 0, 0]}')), null),
  ('a value with no day', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 0.5, jsonb_build_object('source_days', pg_temp.nine(null::date)))), null),
  ('no value and no reason', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', null, jsonb_build_object('missing', pg_temp.nine(null::text)))), null),
  ('a value with a reason for having none', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 0.5, jsonb_build_object('missing', pg_temp.nine('too-old'::text)))), null),
  ('a reason nobody listed', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', null, jsonb_build_object('missing', pg_temp.nine('unsure'::text)))), null),
  ('a value over 1', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 1.01)), null),
  ('a figure from after the day', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 0.5, jsonb_build_object('source_days', pg_temp.nine((now() at time zone 'America/New_York')::date + 2)))), null),
  ('a figure made public after the day', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 0.5, jsonb_build_object('public_days', pg_temp.nine((now() at time zone 'America/New_York')::date + 2)))), null),
  ('a figure read after it was saved', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 0.5, jsonb_build_object('read_times', pg_temp.nine(now() + interval '1 hour')))), null),
  ('a factor with no source', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD', 0.5, jsonb_build_object('sources', pg_temp.nine(null::text)))), null),
  ('an assessment with no rules named', 0, '', jsonb_build_array(pg_temp.company('ZZBAD')), null),
  ('one bad company among good ones', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD'), pg_temp.company('ZZWORSE', 2)), null),
  ('a correction of nothing', 0, 'r', jsonb_build_array(pg_temp.company('ZZBAD')), 'made-up reason'),
  ('a correction that does not say why', 0, 'r', jsonb_build_array(pg_temp.company('ZZONE')), '')
) as wrong(what, ahead, rules, companies, why);

select pg_temp.refused('the job changing a row', 'update public.ranking_factor_days set revision = 9');
select pg_temp.refused('the job deleting a row', 'delete from public.ranking_factor_days');

reset role;

-- As the owner of the tables, whom no grant stops.
select pg_temp.refused('the owner changing a row', 'update public.ranking_factor_days set revision = 9');
select pg_temp.refused('the owner deleting a row', 'delete from public.ranking_factor_days');
select pg_temp.refused('the owner emptying the table', 'truncate public.ranking_factor_days');
select pg_temp.refused('the owner renaming a source', 'update public.ranking_source_sets set sources = sources');
select pg_temp.refused('the owner deleting a source', 'delete from public.ranking_source_sets');

do $$
begin
  if exists (select 1 from public.ranking_factor_days where symbol in ('ZZBAD', 'ZZWORSE')) then raise exception 'part of a refused assessment was saved'; end if;
end;
$$;

-- What a month takes: 22 weekdays, laid down a day at a time after the newest as the job does, with the figures
-- src/lib/research/factors.ts gives and three factors in nine missing.
do $$
declare
  companies integer;
  before bigint;
  mb numeric;
begin
  foreach companies in array array[99, 600] loop
    before := pg_total_relation_size('public.ranking_factor_days');
    for back in 1..22 loop
      insert into public.ranking_factor_days (day, source_set, symbol, rules_version, app_version, factor_values, missing, source_days, public_days, read_times, figures)
      select on_day, (select min(id) from public.ranking_source_sets), 'Z' || lpad(n::text, 4, '0'), 'factors-1 weights-1', '0.1189.5',
        array[0.1234, 0.5678, -0.25, null, null, 0.75, -0.5, null, 0.9]::real[],
        array[null, null, null, 'not-collected', 'not-collected', null, null, 'not-applicable', null],
        array[on_day, on_day, on_day, null, null, on_day, on_day, null, on_day],
        array[on_day, on_day, on_day, null, null, on_day, on_day, null, on_day],
        array_fill(now(), array[9]),
        jsonb_build_object(
          'technical', jsonb_build_object('score', 61.5 + n), 'financial', jsonb_build_object('salesGrowthPct', 12.3456 + n, 'operatingMarginPct', 23.4567 + n),
          'funds', jsonb_build_object('netFunds', 2, 'fundsNaming', 5), 'insiders', jsonb_build_object('balance', 0.123456789, 'boughtUsd', 1234567 + n, 'soldUsd', 7654321 + n),
          'awards', jsonb_build_object('shareOfValuePct', 1.23456789, 'awardsUsd', 123456789 + n), 'chain', jsonb_build_object('othersMovedPct', 12.3456789012345 + n),
          'theme', jsonb_build_object('othersMovedPct', 9.87654321098765 + n), 'news', jsonb_build_object('averageTone', 0.123456789012345, 'headlines', 34),
          'downside', jsonb_build_object('deepestFallPct', -23.4567890123456 - n))
      from (select date '2040-01-01' + companies + back as on_day) as one
      cross join generate_series(1, companies) as n
      order by n;
    end loop;
    mb := round((pg_total_relation_size('public.ranking_factor_days') - before) / 1048576.0, 2);
    raise notice 'ranking_factor_days: a month at % companies takes % MB', companies, mb;
    if companies = 99 and mb > 3 then raise exception 'a month at 99 companies takes % MB, over the 3 MB agreed', mb; end if;
  end loop;
end;
$$;

rollback;
