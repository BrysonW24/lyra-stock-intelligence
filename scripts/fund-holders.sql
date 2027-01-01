-- fund-holders.sql - run by migrate-from-zero.sh after the migrations (183).
-- A quarter's count comes back as it was saved and can be counted again; one that does not add up, or is not for a
-- quarter end, is refused; the job cannot delete a row; and no reader, signed in or not, can reach any of it.
-- Every count is made up, and everything here is rolled back.

set client_min_messages = warning;

begin;

create function pg_temp.refused(what text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    -- Refused by a rule of the table, not for a mistake in this script.
    if sqlstate not in ('23514', '23502', '42501') then raise; end if;
    return;
  end;
  raise exception '% was allowed', what;
end;
$$;
grant execute on function pg_temp.refused(text, text) to service_role;

do $$
declare reader text;
begin
  foreach reader in array array['anon', 'authenticated'] loop
    if has_table_privilege(reader, 'public.fund_holders', 'select, insert, update, delete, truncate') then raise exception '% can reach the fund counts', reader; end if;
  end loop;
  if has_table_privilege('service_role', 'public.fund_holders', 'delete, truncate') then raise exception 'the job can delete a fund count'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.fund_holders'::regclass) then raise exception 'row level security is off'; end if;
end;
$$;

-- As the job.
set local role service_role;

do $$
declare
  put constant text := 'insert into public.fund_holders (symbol, period_end, compared_with, holders, compared, bought_new, added, unchanged, cut, sold_out, usual_change, public_on, source_file) values (''ZZA'', %L, %L, 9, %s, 1, 4, 2, 2, 1, 1.01, %L, ''made-up.zip'')';
begin
  execute format(put, '2026-09-30', '2026-06-30', 10, '2026-11-30');
  update public.fund_holders set holders = 11 where symbol = 'ZZA' and period_end = '2026-09-30';
  if (select holders from public.fund_holders where symbol = 'ZZA') is distinct from 11 then raise exception 'the count did not come back as it was saved'; end if;

  perform pg_temp.refused('a count that does not add up', format(put, '2026-06-30', '2026-03-31', 12, '2026-08-31'));
  perform pg_temp.refused('a day that ends no quarter', format(put, '2026-08-31', '2026-06-30', 10, '2026-11-30'));
  perform pg_temp.refused('a comparison that skips a quarter', format(put, '2026-06-30', '2025-12-31', 10, '2026-08-31'));
  perform pg_temp.refused('a count public before the quarter ended', format(put, '2026-06-30', '2026-03-31', 10, '2026-06-30'));
  perform pg_temp.refused('deleting a count', 'delete from public.fund_holders');
end;
$$;

reset role;
rollback;
