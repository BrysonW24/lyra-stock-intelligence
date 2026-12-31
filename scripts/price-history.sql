-- price-history.sql - run by migrate-from-zero.sh after the migrations (169).
-- A close is kept as given, can be corrected for ten days and then stands, a gap says why and can be filled, and no
-- reader, signed in or not, can read or write one. It then measures what a month takes. Every company is made up, and
-- everything here is rolled back.

set client_min_messages = notice;

begin;

create function pg_temp.refused(what text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    -- Refused for a rule of the table, not for a mistake in this script.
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
  kept text;
begin
  foreach kept in array array['public.price_closes', 'public.share_events', 'public.price_read_to'] loop
    foreach reader in array array['anon', 'authenticated'] loop
      if has_table_privilege(reader, kept, 'select, insert, update, delete, truncate') then raise exception '% can reach %', reader, kept; end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid = kept::regclass) then raise exception 'row level security is off on %', kept; end if;
    if has_table_privilege('service_role', kept, 'delete, truncate') then raise exception 'the job can delete a row of %', kept; end if;
  end loop;
end;
$$;

set local role service_role;

insert into public.price_closes (symbol, day, close, state, read_at) values
  ('ZZNEW', current_date - 2, 10.5, 'closed', timestamptz '2020-01-01'),
  ('ZZOLD', current_date - 40, 20, 'closed', now()),
  ('ZZGAP', current_date - 40, null, 'missing', now()),
  ('ZZHALT', current_date - 40, null, 'not-traded', now());
do $$ begin
  if (select read_at from public.price_closes where symbol = 'ZZNEW') <> now() then raise exception 'a row brought its own read time'; end if;
end $$;

-- What may change: a recent close, a gap that is filled, and a kept close written again unchanged.
update public.price_closes set close = 10.6 where symbol = 'ZZNEW';
update public.price_closes set close = 7, state = 'closed' where symbol = 'ZZGAP';
update public.price_closes set close = 20.0 where symbol = 'ZZOLD';
do $$ begin
  if (select array_agg(close order by symbol) from public.price_closes where symbol in ('ZZGAP', 'ZZNEW', 'ZZOLD')) <> array[7, 10.6, 20]::numeric[] then
    raise exception 'a correction, a filled gap or an old close is not as written';
  end if;
end $$;

select pg_temp.refused(what, statement) from (values
  ('changing a close after ten days', 'update public.price_closes set close = 21 where symbol = ''ZZOLD'''),
  ('dropping a close', 'update public.price_closes set close = null, state = ''missing'' where symbol = ''ZZNEW'''),
  ('moving a row to another company', 'update public.price_closes set symbol = ''ZZMOVED'' where symbol = ''ZZNEW'''),
  ('deleting a row', 'delete from public.price_closes'),
  ('a close from the future', 'insert into public.price_closes (symbol, day, close, state) values (''ZZBAD'', current_date + 3, 1, ''closed'')'),
  ('a close of nought', 'insert into public.price_closes (symbol, day, close, state) values (''ZZBAD'', current_date - 3, 0, ''closed'')'),
  ('no close and no reason', 'insert into public.price_closes (symbol, day, state) values (''ZZBAD'', current_date - 3, ''closed'')'),
  ('a close with a reason for having none', 'insert into public.price_closes (symbol, day, close, state) values (''ZZBAD'', current_date - 3, 1, ''missing'')'),
  ('a reason nobody listed', 'insert into public.price_closes (symbol, day, state) values (''ZZBAD'', current_date - 3, ''unsure'')'),
  ('a split of nought', 'insert into public.share_events (symbol, day, kind, value) values (''ZZBAD'', current_date - 3, ''split'', 0)'),
  ('an exchange nobody listed', 'insert into public.price_read_to (exchange, day) values (''LSE'', current_date)')
) as wrong(what, statement);

reset role;

-- What a month takes: 22 trading days laid down a day at a time, as the job does.
do $$
declare
  names integer;
  before bigint;
  mb numeric;
begin
  foreach names in array array[101, 602] loop
    before := pg_total_relation_size('public.price_closes');
    for n in 1..22 loop
      insert into public.price_closes (symbol, day, close, state)
      select 'Z' || lpad(i::text, 4, '0'), date '2020-01-01' + names + n, round((100 + i + n / 7.0)::numeric, 6), 'closed' from generate_series(1, names) i;
    end loop;
    mb := round((pg_total_relation_size('public.price_closes') - before) / 1048576.0, 2);
    raise notice 'price_closes: a month at % names takes % MB', names, mb;
    if names = 101 and mb > 0.6 then raise exception 'a month at 101 names takes % MB, over the 0.6 MB agreed', mb; end if;
  end loop;
end;
$$;

rollback;
