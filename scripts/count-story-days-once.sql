-- count-story-days-once.sql - run by migrate-from-zero.sh after the migrations (171).
-- One headline several outlets ran in a day counts once, and every outlet still counts. The same cases as
-- src/lib/news/__tests__/story-days.test.ts, which counts them on the page. A short headline, one from the same outlet and
-- one more than six hours away each count. No reader can run the count.

set client_min_messages = warning;

insert into public.ticker_news_map (ticker, headline, source, published_at)
select v.ticker, v.headline, v.source, ((now() at time zone 'America/New_York')::date - 2 + v.hour) at time zone 'America/New_York'
from (values
  ('ZZCOPY', 'Micron raises its outlook for the year', 'Wire', time '10:00'),
  ('ZZCOPY', 'MICRON RAISES ITS OUTLOOK FOR THE YEAR.', 'Ledger', time '12:00'),
  ('ZZCOPY', 'Micron  raises its outlook for the year', 'Desk', time '13:00'),
  ('ZZLATE', 'Micron raises its outlook for the year', 'Wire', time '04:00'),
  ('ZZLATE', 'Micron raises its outlook for the year', 'Ledger', time '10:01'),
  -- One outlet's headline is stored once, so its second report differs by its full stop.
  ('ZZSAME', 'Micron raises its outlook for the year', 'Wire', time '10:00'),
  ('ZZSAME', 'Micron raises its outlook for the year.', 'Wire', time '11:00'),
  ('ZZSHORT', 'Micron shares rise', 'Wire', time '10:00'),
  ('ZZSHORT', 'Micron shares rise', 'Ledger', time '11:00'),
  ('ZZCHAIN', 'Micron raises its outlook for the year', 'Wire', time '04:00'),
  ('ZZCHAIN', 'Micron raises its outlook for the year', 'Ledger', time '08:00'),
  ('ZZCHAIN', 'Micron raises its outlook for the year', 'Desk', time '12:00')
) as v(ticker, headline, source, hour);

do $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  names constant text[] := array['ZZCOPY', 'zzcopy', 'ZZLATE', 'ZZSAME', 'ZZSHORT', 'ZZCHAIN', 'ZZNONE', null];
  written integer;
  got text;
begin
  written := public.count_company_story_days_once(names, today - 3, today - 1, 2);
  if written <> 18 then raise exception 'six companies over three days should be 18 rows, not %', written; end if;

  select string_agg(symbol || ' ' || stories || '/' || outlets, ', ' order by symbol) into got
  from public.company_story_days where symbol like 'ZZ%' and day = today - 2 and rule = 2;
  if got is distinct from 'ZZCHAIN 2/3, ZZCOPY 1/3, ZZLATE 2/2, ZZNONE 0/0, ZZSAME 2/1, ZZSHORT 2/2' then
    raise exception 'counted wrongly: %', got;
  end if;
  if exists (select 1 from public.company_story_days where symbol like 'ZZ%' and day <> today - 2 and stories <> 0) then
    raise exception 'a story was counted on another day';
  end if;

  written := public.count_company_story_days_once(names, today - 3, today - 1, 2);
  if written <> 0 then raise exception 'nothing changed, and % rows were written', written; end if;

  begin
    perform public.count_company_story_days_once(array['ZZCOPY'], today - 3, today, 2);
    raise exception 'today was counted' using errcode = 'ZZ001';
  exception when raise_exception then null;
  end;
  begin
    perform public.count_company_story_days_once(array['ZZCOPY'], today - 10, today - 1, 2);
    raise exception 'a day whose stories may be deleted was counted' using errcode = 'ZZ001';
  exception when raise_exception then null;
  end;

  if has_function_privilege('anon', 'public.count_company_story_days_once(text[], date, date, integer)', 'execute')
    or has_function_privilege('authenticated', 'public.count_company_story_days_once(text[], date, date, integer)', 'execute') then
    raise exception 'a reader can run the count';
  end if;
  if not has_function_privilege('service_role', 'public.count_company_story_days_once(text[], date, date, integer)', 'execute') then
    raise exception 'the worker cannot run the count';
  end if;
end;
$$;

delete from public.company_story_days where symbol like 'ZZ%';
delete from public.ticker_news_map where ticker like 'ZZ%';
