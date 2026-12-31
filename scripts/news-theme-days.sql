-- news-theme-days.sql - run by migrate-from-zero.sh after the migrations (179).
-- A session's count comes back as it was saved; a part count can be replaced by a whole one, or by one with
-- fewer companies unread, and by nothing else; a whole one can't be changed or deleted; an old session is refused; and no reader, signed in or not, can read or write any of
-- it. Every count is made up, and everything here is rolled back.

set client_min_messages = warning;

begin;

create function pg_temp.refused(what text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    -- Refused by a rule of the table or the save itself, not for a mistake in this script.
    if sqlstate not in ('P0001', '23514', '23502', '42501') then raise; end if;
    return;
  end;
  raise exception '% was allowed', what;
end;
$$;
grant execute on function pg_temp.refused(text, text) to service_role;

do $$
declare
  reader text;
  save constant text := 'public.save_news_theme_day(date, smallint, boolean, integer, jsonb, integer, text[], text)';
begin
  foreach reader in array array['anon', 'authenticated'] loop
    if has_table_privilege(reader, 'public.news_theme_days', 'select, insert, update, delete, truncate') then raise exception '% can reach the saved counts', reader; end if;
    if has_function_privilege(reader, save, 'execute') then raise exception '% can save a count', reader; end if;
  end loop;
  if has_table_privilege('service_role', 'public.news_theme_days', 'delete, truncate') then raise exception 'the job can delete a saved count'; end if;
  if not has_function_privilege('service_role', save, 'execute') then raise exception 'the job cannot save a count'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.news_theme_days'::regclass) then raise exception 'row level security is off'; end if;
end;
$$;

-- As the job.
set local role service_role;

do $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  part constant jsonb := '{"ai": {"weight": 1, "stories": 1, "mostlyOne": null}}';
  whole constant jsonb := '{"ai": {"weight": 1.5, "stories": 2, "mostlyOne": {"symbol": "ZZA", "stories": 2}}, "chips": {"weight": 0.5, "stories": 1, "mostlyOne": null}}';
begin
  if public.save_news_theme_day(today, 960::smallint, false, 1, part, 3, '{ZZA,ZZB}', 'v0') <> 1 then raise exception 'a part count was not saved'; end if;
  if public.save_news_theme_day(today, 960::smallint, false, 1, part, 3, '{ZZA,ZZC}', 'v1') <> 0 then raise exception 'a part count replaced one as full'; end if;
  if public.save_news_theme_day(today, 960::smallint, false, 1, part, 3, '{ZZA}', 'v1') <> 1 then raise exception 'a fuller part count did not replace a thinner one'; end if;
  if public.save_news_theme_day(today, 960::smallint, false, 1, part, 3, '{ZZA,ZZB}', 'v1') <> 0 then raise exception 'a thinner part count replaced a fuller one'; end if;
  if public.save_news_theme_day(today, 960::smallint, true, 2, whole, 3, '{}', 'v2') <> 1 then raise exception 'a whole count did not replace a part one'; end if;
  if public.save_news_theme_day(today, 960::smallint, true, 1, part, 3, '{}', 'v3') <> 0 then raise exception 'a whole count was replaced'; end if;
  if (select (themes, stories, unread, app_version) is distinct from (whole, 2, '{}'::text[], 'v2'::text) from public.news_theme_days where session = today) then raise exception 'the count did not come back as it was saved'; end if;

  perform pg_temp.refused('changing a whole count', format('update public.news_theme_days set stories = 9 where session = %L', today));
  perform pg_temp.refused('deleting a count', format('delete from public.news_theme_days where session = %L', today));
  perform pg_temp.refused('a session long past', format('select public.save_news_theme_day(%L, 960::smallint, true, 0, ''{}'', 3, ''{}'', ''v1'')', today - 5));
  perform pg_temp.refused('a session not reached', format('select public.save_news_theme_day(%L, 960::smallint, true, 0, ''{}'', 3, ''{}'', ''v1'')', today + 1));
  perform pg_temp.refused('a whole count with a company not read', format('select public.save_news_theme_day(%L, 960::smallint, true, 0, ''{}'', 3, ''{ZZA}'', ''v1'')', today - 1));
  perform pg_temp.refused('a count to another time of day', format('select public.save_news_theme_day(%L, 600::smallint, true, 0, ''{}'', 3, ''{}'', ''v1'')', today - 1));
  perform pg_temp.refused('stories in no theme', format('select public.save_news_theme_day(%L, 960::smallint, true, 2, ''{}'', 3, ''{}'', ''v1'')', today - 1));
end;
$$;

reset role;

-- Not even the owner of the database, by hand.
do $$
begin
  perform pg_temp.refused('deleting as the owner', 'delete from public.news_theme_days');
  perform pg_temp.refused('emptying as the owner', 'truncate public.news_theme_days');
end;
$$;

rollback;
