-- price-trail.sql - run by migrate-from-zero.sh after the migrations (177, 180).
-- A saved price that is written over leaves the first one behind, a price that did not change leaves nothing, a trail that
-- cannot be written never stops a price being saved, and no reader can reach either table. It then measures a month.
-- Every company is made up, and everything here is rolled back.

set client_min_messages = notice;

begin;

create function pg_temp.refused(what text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    -- Refused for a rule of the table, not for a mistake in this script.
    if sqlstate not in ('23514', '23502', '23505', '42501') then raise; end if;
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
  foreach kept in array array['public.price_corrections', 'public.price_refusals'] loop
    foreach reader in array array['anon', 'authenticated'] loop
      if has_table_privilege(reader, kept, 'select, insert, update, delete, truncate') then raise exception '% can reach %', reader, kept; end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid = kept::regclass) then raise exception 'row level security is off on %', kept; end if;
    if has_table_privilege('service_role', kept, 'update, delete, truncate') then raise exception 'the scan can change a row of %', kept; end if;
  end loop;
end;
$$;

insert into public.stock_tickers (symbol, company_name) values ('ZZONE', 'Made Up One'), ('ZZTWO', 'Made Up Two');

-- The way the scan saves: one statement, written over by company, timeframe and hour.
create function pg_temp.save(company text, hours integer, price numeric, traded numeric default 100, first_hour integer default 1)
returns void language sql as $$
  insert into public.stock_candles (symbol, timeframe, candle_time, open, high, low, close, volume)
  select company, '1h', timestamptz '2026-12-01 14:30+00' + make_interval(hours => h), price, price + 1, price - 1, price, traded
  from generate_series(first_hour, first_hour + hours - 1) h
  on conflict (symbol, timeframe, candle_time) do update set
    open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume;
$$;
grant execute on function pg_temp.save(text, integer, numeric, numeric, integer) to service_role;

-- The hosted database gives the scan these from the start; an empty Postgres does not.
grant select, insert, update on public.stock_candles to service_role;

set local role service_role;

select pg_temp.save('ZZONE', 8, 100);
select pg_temp.save('ZZTWO', 8, 40);
select pg_temp.save('ZZONE', 8, 100);              -- the same again
select pg_temp.save('ZZONE', 8, 100, 250);         -- only the volume
select pg_temp.save('ZZONE', 8, 100.0004);         -- only the rounding
do $$ begin
  if exists (select 1 from public.price_corrections) then raise exception 'a price that did not change left a correction'; end if;
end $$;

-- One hour put right.
select pg_temp.save('ZZONE', 1, 103, first_hour => 8);
do $$
declare
  kept record;
begin
  select * into strict kept from public.price_corrections;
  if (kept.symbol, kept.timeframe, kept.bars, kept.lowest) is distinct from ('ZZONE'::text, '1h'::text, 1, round(103 / 100.0004, 6))
    or kept.highest <> kept.lowest or kept.first_bar <> timestamptz '2026-12-01 22:30+00' or kept.last_bar <> kept.first_bar then
    raise exception 'the correction is not as it happened: %', kept;
  end if;
  if (kept.changed -> 0 -> 1 ->> 3)::numeric <> 100.0004 or (kept.changed -> 0 -> 2 ->> 3)::numeric <> 103 then raise exception 'the first price is lost: %', kept.changed; end if;
  if (select close from public.stock_candles where symbol = 'ZZONE' and candle_time = kept.first_bar) <> 103 then raise exception 'the corrected price was not saved'; end if;
end $$;

-- The source goes back to the first price, and to the second again: both are kept already. A third price is new.
select pg_temp.save('ZZONE', 1, 100.0004, first_hour => 8);
do $$ begin
  if (select close from public.stock_candles where symbol = 'ZZONE' and candle_time = timestamptz '2026-12-01 22:30+00') <> 100.0004 then raise exception 'going back was not saved'; end if;
end $$;
select pg_temp.save('ZZONE', 1, 103, first_hour => 8);
do $$ begin
  if (select count(*) from public.price_corrections) <> 1 then raise exception 'a price already kept for the hour was kept again'; end if;
end $$;
select pg_temp.save('ZZONE', 1, 104, first_hour => 8);
-- Another hour going to a price that only this hour has held is new, and a save of both keeps that one alone.
set local timezone = 'Australia/Sydney';
select pg_temp.save('ZZONE', 2, 103, first_hour => 7);
set local timezone = 'UTC';
do $$
declare
  kept record;
begin
  if (select count(*) from public.price_corrections) <> 3 then raise exception 'a new price was not kept once'; end if;
  select * into strict kept from public.price_corrections order by id desc limit 1;
  if (kept.bars, kept.first_bar, kept.last_bar, jsonb_array_length(kept.changed)) is distinct from (1, timestamptz '2026-12-01 21:30+00', timestamptz '2026-12-01 21:30+00', 1) then
    raise exception 'a save of one new price and one repeat is not the new one alone: %', kept;
  end if;
end $$;

-- A two for one split put through the past: one row, and only five of the hours.
update public.stock_candles set open = open / 2, high = high / 2, low = low / 2, close = close / 2 where symbol = 'ZZTWO';
do $$
declare
  kept record;
begin
  select * into strict kept from public.price_corrections where symbol = 'ZZTWO';
  if (kept.bars, kept.lowest, kept.highest, jsonb_array_length(kept.changed)) is distinct from (8, 0.5::numeric, 0.5::numeric, 5) then raise exception 'a split is not one row: %', kept; end if;
end $$;

-- A high that moves with the close left alone counts. A price that goes missing counts. A gap that is filled does not.
update public.stock_candles set high = 30 where symbol = 'ZZTWO' and candle_time = timestamptz '2026-12-01 15:30+00';
update public.stock_candles set close = null where symbol = 'ZZTWO' and candle_time = timestamptz '2026-12-01 16:30+00';
update public.stock_candles set close = 21 where symbol = 'ZZTWO' and candle_time = timestamptz '2026-12-01 16:30+00';
-- An hour that never had an open price still has none: nothing changed.
insert into public.stock_candles (symbol, timeframe, candle_time, close) values ('ZZTWO', '1h', timestamptz '2026-12-02 15:30+00', 20);
update public.stock_candles set volume = 5 where symbol = 'ZZTWO' and candle_time = timestamptz '2026-12-02 15:30+00';
do $$ begin
  if (select array_agg(lowest order by id) from public.price_corrections where symbol = 'ZZTWO') is distinct from array[0.5, 1, null]::numeric[] then
    raise exception 'a moved high, a lost price or a filled gap is not told apart';
  end if;
end $$;

insert into public.price_refusals (symbol, timeframe, day, kind, reason, bars) values ('ZZONE', '1h', '2026-12-01', 'impossible', 'a high below the low', '[["2026-12-01T15:30:00Z", 1, 1, 2, 1, 5]]');
select pg_temp.refused(what, statement) from (values
  ('changing a correction', 'update public.price_corrections set bars = 9'),
  ('deleting a correction', 'delete from public.price_corrections'),
  ('changing a refusal', 'update public.price_refusals set reason = ''x'''),
  ('a second refusal of a kind in a day', 'insert into public.price_refusals (symbol, timeframe, day, kind, reason, bars) values (''ZZONE'', ''1h'', ''2026-12-01'', ''impossible'', ''x'', ''[1]'')'),
  ('a kind nobody listed', 'insert into public.price_refusals (symbol, timeframe, day, kind, reason, bars) values (''ZZONE'', ''1h'', ''2026-12-02'', ''late'', ''x'', ''[1]'')'),
  ('a refusal with no prices', 'insert into public.price_refusals (symbol, timeframe, day, kind, reason, bars) values (''ZZONE'', ''1h'', ''2026-12-02'', ''jump'', ''x'', ''[]'')')
) as wrong(what, statement);

reset role;

-- The trail breaks, and the price is still saved.
alter table public.price_corrections add constraint broken check (bars < 0) not valid;
set local role service_role;
select pg_temp.save('ZZONE', 1, 77);
do $$ begin
  if (select close from public.stock_candles where symbol = 'ZZONE' and candle_time = timestamptz '2026-12-01 15:30+00') <> 77 then raise exception 'a broken trail stopped a price being saved'; end if;
end $$;
reset role;
alter table public.price_corrections drop constraint broken;

-- What a month takes if every one of 99 companies is corrected at every one of 13 scans a day, which is the most there is.
do $$
declare
  before bigint := pg_total_relation_size('public.price_corrections');
begin
  insert into public.price_corrections (symbol, timeframe, bars, first_bar, last_bar, lowest, highest, changed)
  select 'ZZ' || c, '1h', 4, now(), now(), 0.998123, 1.001234,
         (select jsonb_agg(jsonb_build_array(now(), jsonb_build_array(123.4567, 124.5678, 122.3456, 123.9876), jsonb_build_array(123.4568, 124.5679, 122.3457, 123.9877))) from generate_series(1, 4))
  from generate_series(1, 22 * 13) scan, generate_series(1, 99) c;
  raise notice 'price_corrections: at the very most, a month at 99 companies takes % MB', round((pg_total_relation_size('public.price_corrections') - before) / 1048576.0, 2);
end $$;

rollback;
