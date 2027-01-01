-- radar-score-days.sql - run by migrate-from-zero.sh after the migrations (168).
-- A session's list is saved whole or not at all and comes back in Radar's own order; a saved score can't be changed or
-- deleted; a name with none can be filled once; an old session is refused; and no reader, signed in or not, can read or
-- write any of it. Every name is made up, and everything here is rolled back.

set client_min_messages = warning;

begin;

create function pg_temp.refused(what text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    -- Refused by a rule of the table or the save itself, not for a mistake in this script.
    if sqlstate not in ('P0001', '23514', '23502', '21000', '42501') then raise; end if;
    return;
  end;
  raise exception '% was allowed', what;
end;
$$;
grant execute on function pg_temp.refused(text, text) to service_role;

do $$
declare
  reader text;
  save constant text := 'public.save_radar_score_day(date, text, jsonb)';
begin
  foreach reader in array array['anon', 'authenticated'] loop
    if has_table_privilege(reader, 'public.radar_score_days', 'select, insert, update, delete, truncate') then raise exception '% can reach the saved lists', reader; end if;
    if has_function_privilege(reader, save, 'execute') then raise exception '% can save a list', reader; end if;
  end loop;
  if has_table_privilege('service_role', 'public.radar_score_days', 'delete, truncate') then raise exception 'the job can delete a saved list'; end if;
  if not has_function_privilege('service_role', save, 'execute') then raise exception 'the job cannot save a list'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.radar_score_days'::regclass) then raise exception 'row level security is off'; end if;
end;
$$;

-- As the job.
set local role service_role;

do $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  written integer;
  listed text;
begin
  -- Three level on 70, given in no order, one at 0, and two that could not be scored.
  written := public.save_radar_score_day(today, 'v1', jsonb_build_array(
    jsonb_build_object('symbol', 'ZZC', 'score', 70, 'scored_day', today),
    jsonb_build_object('symbol', 'ZZA', 'score', 70, 'scored_day', today),
    jsonb_build_object('symbol', 'ZZLATE', 'missing', 'behind', 'scored_day', today - 1),
    jsonb_build_object('symbol', 'ZZTOP', 'score', 91, 'scored_day', today),
    jsonb_build_object('symbol', 'ZZNONE', 'missing', 'no-score'),
    jsonb_build_object('symbol', 'ZZLOW', 'score', 0, 'scored_day', today),
    jsonb_build_object('symbol', 'ZZB', 'score', 70, 'scored_day', today)));
  if written <> 7 then raise exception 'seven names should be seven rows, not %', written; end if;

  select string_agg(symbol, ' ' order by score desc nulls last, symbol collate "C") into listed from public.radar_score_days where day = today and symbol like 'ZZ%';
  if listed <> 'ZZTOP ZZA ZZB ZZC ZZLOW ZZLATE ZZNONE' then raise exception 'the saved list came back as %', listed; end if;

  -- A second run fills the name that had none, and leaves the rest alone.
  written := public.save_radar_score_day(today, 'v2', jsonb_build_array(
    jsonb_build_object('symbol', 'ZZTOP', 'score', 12, 'scored_day', today),
    jsonb_build_object('symbol', 'ZZA', 'missing', 'no-score'),
    jsonb_build_object('symbol', 'ZZNONE', 'score', 44, 'scored_day', today),
    jsonb_build_object('symbol', 'ZZLATE', 'missing', 'no-score')));
  if written <> 1 then raise exception 'one name should have been filled, not %', written; end if;
  if (select score from public.radar_score_days where day = today and symbol = 'ZZTOP') <> 91 then raise exception 'a saved score was changed'; end if;
  if (select score from public.radar_score_days where day = today and symbol = 'ZZA') is distinct from 70 then raise exception 'a saved score was lost'; end if;
  if (select app_version from public.radar_score_days where day = today and symbol = 'ZZNONE') <> 'v2' then raise exception 'a filled score does not say which release made it'; end if;

  perform pg_temp.refused('changing a saved score', format('update public.radar_score_days set score = 1 where day = %L and symbol = ''ZZTOP''', today));
  perform pg_temp.refused('deleting a saved score', format('delete from public.radar_score_days where day = %L', today));
  perform pg_temp.refused('a session long past', format('select public.save_radar_score_day(%L, ''v1'', ''[{"symbol":"ZZOLD","missing":"no-score"}]'')', today - 5));
  perform pg_temp.refused('a session not reached', format('select public.save_radar_score_day(%L, ''v1'', ''[{"symbol":"ZZNEW","missing":"no-score"}]'')', today + 1));
  perform pg_temp.refused('a name given twice', format('select public.save_radar_score_day(%L, ''v1'', ''[{"symbol":"ZZTWO","missing":"no-score"},{"symbol":"ZZTWO","score":5,"scored_day":"%s"}]'')', today, today));
  perform pg_temp.refused('no score and no reason', format('select public.save_radar_score_day(%L, ''v1'', ''[{"symbol":"ZZGOOD","score":5,"scored_day":"%s"},{"symbol":"ZZBAD"}]'')', today, today));
  if exists (select 1 from public.radar_score_days where symbol in ('ZZGOOD', 'ZZTWO')) then raise exception 'part of a refused list was saved'; end if;
end;
$$;

reset role;

-- Not even the owner of the database, by hand.
do $$
begin
  perform pg_temp.refused('deleting as the owner', 'delete from public.radar_score_days where symbol like ''ZZ%''');
  perform pg_temp.refused('emptying as the owner', 'truncate public.radar_score_days');
end;
$$;

rollback;
