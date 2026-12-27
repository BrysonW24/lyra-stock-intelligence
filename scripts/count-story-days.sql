-- count-story-days.sql - run by migrate-from-zero.sh after the migrations (162).
-- Stories are counted by New York day from what is stored. A company read with no story is 0; one not read has no row.
-- A second count adds a late story and leaves an unchanged row alone. A day that is not over, or whose stories may be
-- deleted already, is refused. No reader, signed in or not, can read the counts or run the count.

set client_min_messages = warning;

insert into public.ticker_news_map (ticker, headline, source, published_at)
select v.ticker, v.headline, v.source, ((now() at time zone 'America/New_York')::date + v.day + v.hour) at time zone 'America/New_York'
from (values
  -- Two days ago: one headline from two outlets is two stories. 11:30pm is still that day, and is tomorrow in UTC.
  ('ZZLOUD', 'One', 'Wire A', -2, time '00:00'), ('ZZLOUD', 'One', 'Wire B', -2, time '09:00'), ('ZZLOUD', 'Two', 'Wire A', -2, time '23:30'),
  -- Yesterday, then today, which is not over.
  ('ZZLOUD', 'Three', 'Wire C', -1, time '12:00'), ('ZZLOUD', 'Four', 'Wire C', 0, time '00:00'),
  -- Named by a story, but its own read did not answer.
  ('ZZREFUSED', 'Five', 'Wire A', -1, time '12:00')
) as v(ticker, headline, source, day, hour);

do $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  written integer;
  wrong text;
begin
  -- A name given twice, in either case, is one company.
  written := public.count_company_story_days(array['ZZLOUD', 'zzloud', 'ZZQUIET', null], today - 7, today - 1, 1);
  if written <> 14 then raise exception 'two companies over seven days should be 14 rows, not %', written; end if;

  select string_agg(k.symbol || ' ' || k.day || ' ' || k.stories || '/' || k.outlets, ', ') into wrong
  from public.company_story_days k
  where k.symbol like 'ZZ%' and (k.stories, k.outlets) is distinct from (
    case when k.symbol = 'ZZLOUD' and k.day = today - 2 then 3 when k.symbol = 'ZZLOUD' and k.day = today - 1 then 1 else 0 end,
    case when k.symbol = 'ZZLOUD' and k.day = today - 2 then 2 when k.symbol = 'ZZLOUD' and k.day = today - 1 then 1 else 0 end);
  if wrong is not null then raise exception 'counted wrongly: %', wrong; end if;
  if exists (select 1 from public.company_story_days where symbol = 'ZZREFUSED') then
    raise exception 'a company that was not read was counted';
  end if;

  written := public.count_company_story_days(array['ZZLOUD', 'ZZQUIET'], today - 7, today - 1, 1);
  if written <> 0 then raise exception 'nothing changed, and % rows were written', written; end if;

  insert into public.ticker_news_map (ticker, headline, source, published_at)
  values ('ZZLOUD', 'Late', 'Wire D', (today - 1 + time '13:00') at time zone 'America/New_York');
  written := public.count_company_story_days(array['ZZLOUD', 'ZZQUIET'], today - 7, today - 1, 1);
  if written <> 1 or (select stories from public.company_story_days where symbol = 'ZZLOUD' and day = today - 1) <> 2 then
    raise exception 'a late story was not added: % rows', written;
  end if;

  begin
    perform public.count_company_story_days(array['ZZLOUD'], today - 7, today, 1);
    raise exception 'today was counted' using errcode = 'ZZ001';
  exception when raise_exception then null;
  end;
  begin
    perform public.count_company_story_days(array['ZZLOUD'], today - 10, today - 1, 1);
    raise exception 'a day whose stories may be deleted was counted' using errcode = 'ZZ001';
  exception when raise_exception then null;
  end;
end;
$$;

do $$
declare reader text;
begin
  foreach reader in array array['anon', 'authenticated'] loop
    if has_table_privilege(reader, 'public.company_story_days', 'select, insert, update, delete') then
      raise exception '% can reach company_story_days', reader;
    end if;
    if has_function_privilege(reader, 'public.count_company_story_days(text[], date, date, integer)', 'execute') then
      raise exception '% can run count_company_story_days', reader;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.count_company_story_days(text[], date, date, integer)', 'execute') then
    raise exception 'the worker cannot run count_company_story_days';
  end if;
end;
$$;

delete from public.company_story_days where symbol like 'ZZ%';
delete from public.ticker_news_map where ticker like 'ZZ%';
