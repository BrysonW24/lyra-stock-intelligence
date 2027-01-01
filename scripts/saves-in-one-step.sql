-- saves-in-one-step.sql - run by migrate-from-zero.sh after the migrations (164, 170, 174). As a signed-in reader: a new holding
-- keeps its market's currency, a correction, an import of sales, a part sale or a whole one is saved whole or not at all, a stale
-- page changes nothing, and one account can never touch another's. Every name, person and figure is made up.

set client_min_messages = warning;

do $$
declare
  fn record;
  seen int := 0;
begin
  for fn in
    select p.oid, p.oid::regprocedure::text as sig, p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('add_holdings_if_absent', 'replace_imported_holding', 'save_imported_sales', 'save_practice_sale', 'save_practice_close')
  loop
    seen := seen + 1;
    if fn.prosecdef then raise exception '% does not run as the signed-in person', fn.sig; end if;
    if has_function_privilege('anon', fn.oid, 'execute') then raise exception '% can be executed by anon', fn.sig; end if;
    if not has_function_privilege('authenticated', fn.oid, 'execute') then raise exception '% cannot be executed by a signed-in account', fn.sig; end if;
  end loop;
  if seen <> 5 then raise exception 'expected 5 functions, found %', seen; end if;
end $$;

begin;

insert into auth.users (id, email) values
  ('71640000-0000-4000-8000-000000000001', 'step-a@example.test'),
  ('71640000-0000-4000-8000-000000000002', 'step-b@example.test');
insert into public.profiles (id, email, display_name) values
  ('71640000-0000-4000-8000-000000000001', 'step-a@example.test', 'Step A'),
  ('71640000-0000-4000-8000-000000000002', 'step-b@example.test', 'Step B')
on conflict (id) do nothing;
insert into public.stock_tickers (symbol, provider_symbol, company_name)
select s, s, 'Fixture' from unnest(array['ZZAUS.AX', 'ZZOLD.AX', 'ZZUSA', 'ZZTWO']) as s;

-- What Supabase grants a signed-in account on these tables; the plain database here has to be told.
grant select, insert, update on public.portfolio_positions, public.paper_accounts, public.paper_positions, public.paper_trades, public.paper_orders to authenticated;
grant delete on public.paper_positions to authenticated;

select set_config('request.jwt.claim.sub', '71640000-0000-4000-8000-000000000001', true);
set local role authenticated;

-- Holdings.
do $$
declare
  a constant uuid := '71640000-0000-4000-8000-000000000001';
  b constant uuid := '71640000-0000-4000-8000-000000000002';
  answer jsonb;
  seen jsonb;
  stale jsonb;
  lot uuid;
  n integer;
begin
  answer := public.add_holdings_if_absent('[{"symbol":"zzaus.ax","quantity":10,"average_buy_price":40,"purchase_date":"2026-01-05"},{"symbol":"ZZUSA","quantity":5,"average_buy_price":100,"purchase_date":"2026-01-06"}]');
  if (answer ->> 'inserted')::int <> 2 then raise exception 'expected 2 holdings saved: %', answer; end if;
  if (select currency from public.portfolio_positions where symbol = 'ZZAUS.AX') is distinct from 'AUD' then raise exception 'an ASX holding is not in Australian dollars'; end if;
  if (select currency from public.portfolio_positions where symbol = 'ZZUSA') is distinct from 'USD' then raise exception 'a US holding is not in US dollars'; end if;
  answer := public.add_holdings_if_absent('[{"symbol":"ZZUSA","quantity":9,"average_buy_price":1}]');
  if (answer ->> 'inserted')::int <> 0 or answer -> 'already_held' <> '["ZZUSA"]' then raise exception 'a held name was added again: %', answer; end if;

  begin
    perform public.add_holdings_if_absent('[{"symbol":"ZZTWO","quantity":1,"average_buy_price":10},{"symbol":"ZZTWO","quantity":1,"average_buy_price":10,"purchase_date":"2026-01-05"}]');
    raise exception 'an undated lot was saved beside a dated one' using errcode = 'ZZ001';
  exception when sqlstate 'P0001' then null;
  end;
  if exists (select 1 from public.portfolio_positions where symbol = 'ZZTWO') then raise exception 'part of a refused save was kept'; end if;

  -- A correction keeps the lot and its levels, and adds the new one.
  update public.portfolio_positions set stop_loss_price = 80 where symbol = 'ZZUSA' returning id into lot;
  select jsonb_agg(to_jsonb(p) order by p.id) into seen from public.portfolio_positions p where p.symbol = 'ZZUSA';
  stale := seen;
  n := public.replace_imported_holding('ZZUSA', seen, jsonb_build_array(
    jsonb_build_object('id', lot, 'quantity', 7, 'average_buy_price', 100, 'brokerage_fee', 2, 'purchase_date', '2026-01-06', 'is_active', true),
    jsonb_build_object('id', null, 'quantity', 3, 'average_buy_price', 120, 'brokerage_fee', 0, 'purchase_date', '2026-02-06', 'is_active', true)));
  if n <> 2 then raise exception 'expected 2 lots written, got %', n; end if;
  if (select (quantity, stop_loss_price, is_active) from public.portfolio_positions where id = lot) is distinct from (7::numeric, 80::numeric, true) then raise exception 'the corrected lot is wrong'; end if;
  if (select sum(quantity) from public.portfolio_positions where symbol = 'ZZUSA' and is_active) <> 10 then raise exception 'the lots do not add up'; end if;

  -- The same page sent again was drawn before that correction.
  begin
    perform public.replace_imported_holding('ZZUSA', stale, '[{"quantity":1,"average_buy_price":1,"purchase_date":"2026-01-06"}]');
    raise exception 'a stale page was saved' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;

  -- A bad row undoes the lot switched off before it.
  select jsonb_agg(to_jsonb(p) order by p.id) into seen from public.portfolio_positions p where p.symbol = 'ZZUSA';
  begin
    perform public.replace_imported_holding('ZZUSA', seen, '[{"quantity":0,"average_buy_price":1,"purchase_date":"2026-01-06"}]');
    raise exception 'no shares were saved as a holding' using errcode = 'ZZ001';
  exception when sqlstate '22023' then null;
  end;
  if (select sum(quantity) from public.portfolio_positions where symbol = 'ZZUSA' and is_active) <> 10 then raise exception 'a refused correction changed a holding'; end if;

  -- Someone else, holding the first person's whole page, reaches nothing.
  perform set_config('request.jwt.claim.sub', b::text, true);
  begin
    perform public.replace_imported_holding('ZZUSA', seen, '[{"quantity":1,"average_buy_price":1,"purchase_date":"2026-01-06"}]');
    raise exception 'another account''s holding was replaced' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;
  perform set_config('request.jwt.claim.sub', a::text, true);
  if (select count(*) from public.portfolio_positions where symbol = 'ZZUSA' and is_active) <> 2 then raise exception 'another account changed a holding'; end if;
end $$;

-- An ASX lot saved before 164 is marked with the old default, US dollars, or with nothing. It can be corrected while
-- held, and brought back once removed. Its mark stays as it was; a new lot beside it is in Australian dollars.
do $$
declare
  a constant uuid := '71640000-0000-4000-8000-000000000001';
  mark text;
  seen jsonb;
  lot uuid;
  n integer;
begin
  foreach mark in array array['USD', null, ''] loop
    update public.portfolio_positions set is_active = false where symbol = 'ZZOLD.AX';
    insert into public.portfolio_positions (user_id, symbol, quantity, average_buy_price, brokerage_fee, purchase_date, is_active, currency)
      values (a, 'ZZOLD.AX', 10, case when mark is null then 41 when mark = '' then 42 else 40 end, 5, '2026-01-05', true, mark)
      returning id into lot;

    select jsonb_agg(to_jsonb(p) order by p.id) into seen from public.portfolio_positions p where p.symbol = 'ZZOLD.AX';
    n := public.replace_imported_holding('ZZOLD.AX', seen, jsonb_build_array(
      (select jsonb_build_object('id', p.id, 'quantity', 12, 'average_buy_price', p.average_buy_price, 'brokerage_fee', 6, 'purchase_date', p.purchase_date) from public.portfolio_positions p where p.id = lot),
      (select jsonb_build_object('id', null, 'quantity', 3, 'average_buy_price', p.average_buy_price + 10, 'brokerage_fee', 0, 'purchase_date', '2026-02-05') from public.portfolio_positions p where p.id = lot)));
    if n <> 2 then raise exception 'mark %: expected 2 lots written, got %', mark, n; end if;
    if (select (quantity, brokerage_fee, is_active) from public.portfolio_positions where id = lot) is distinct from (12::numeric, 6::numeric, true) then raise exception 'mark %: the older lot was not corrected', mark; end if;
    if (select currency from public.portfolio_positions where id = lot) is distinct from mark then raise exception 'mark %: a saved currency was rewritten', mark; end if;
    if (select array_agg(currency) from public.portfolio_positions where symbol = 'ZZOLD.AX' and is_active and id <> lot) is distinct from array['AUD'] then raise exception 'mark %: the new lot is not in Australian dollars', mark; end if;

    -- Removed, then the same lot imported again.
    update public.portfolio_positions set is_active = false where symbol = 'ZZOLD.AX';
    select jsonb_agg(to_jsonb(p) order by p.id) into seen from public.portfolio_positions p where p.symbol = 'ZZOLD.AX';
    n := public.replace_imported_holding('ZZOLD.AX', seen, jsonb_build_array(
      (select jsonb_build_object('id', p.id, 'quantity', 10, 'average_buy_price', p.average_buy_price, 'brokerage_fee', 5, 'purchase_date', p.purchase_date) from public.portfolio_positions p where p.id = lot)));
    if n <> 1 or (select array_agg(id) from public.portfolio_positions where symbol = 'ZZOLD.AX' and is_active) is distinct from array[lot] then raise exception 'mark %: the removed lot did not come back once', mark; end if;
  end loop;

  -- A currency someone put there is not the old default.
  update public.portfolio_positions set currency = 'GBP' where id = lot;
  select jsonb_agg(to_jsonb(p) order by p.id) into seen from public.portfolio_positions p where p.symbol = 'ZZOLD.AX';
  begin
    perform public.replace_imported_holding('ZZOLD.AX', seen, '[{"quantity":1,"average_buy_price":1,"purchase_date":"2026-01-06"}]');
    raise exception 'a holding in pounds was replaced as Australian dollars' using errcode = 'ZZ001';
  exception when sqlstate '22023' then null;
  end;
  if (select array_agg(id) from public.portfolio_positions where symbol = 'ZZOLD.AX' and is_active) is distinct from array[lot] then raise exception 'a refused correction changed a holding'; end if;

  -- Nor is another currency on a US holding.
  update public.portfolio_positions set currency = 'AUD' where symbol = 'ZZUSA' and is_active;
  select jsonb_agg(to_jsonb(p) order by p.id) into seen from public.portfolio_positions p where p.symbol = 'ZZUSA';
  begin
    perform public.replace_imported_holding('ZZUSA', seen, '[{"quantity":1,"average_buy_price":1,"purchase_date":"2026-01-06"}]');
    raise exception 'a US holding marked in Australian dollars was replaced' using errcode = 'ZZ001';
  exception when sqlstate '22023' then null;
  end;
  update public.portfolio_positions set currency = 'USD' where symbol = 'ZZUSA' and is_active;
end $$;

-- Imported sales.
do $$
declare
  a constant uuid := '71640000-0000-4000-8000-000000000001';
  b constant uuid := '71640000-0000-4000-8000-000000000002';
  first_sale constant jsonb := '[{"symbol":"ZZUSA","currency":"USD","quantity":1,"bought_on":"2026-01-06","cost":100,"sold_on":"2026-03-02","proceeds":110,"trade_number":"T-1","fingerprint":"one","piece":1}]';
  second_sale constant jsonb := '[{"symbol":"ZZUSA","currency":"USD","quantity":1,"bought_on":"2026-01-06","cost":100,"sold_on":"2026-03-03","proceeds":120,"trade_number":"T-2","fingerprint":"two","piece":1}]';
  old uuid;
begin
  if public.save_imported_sales('{}', '{}', first_sale) <> 1 then raise exception 'the first sale was not saved'; end if;
  select id into old from public.sold_lots where trade_number = 'T-1';
  if public.save_imported_sales(array[old], array[old], second_sale) <> 1 then raise exception 'the replacing sale was not saved'; end if;
  if (select array_agg(trade_number) from public.sold_lots where undone_at is null) <> array['T-2'] then raise exception 'the replaced sale still counts'; end if;
  if (select count(*) from public.sold_lots) <> 2 then raise exception 'a replaced sale was deleted'; end if;

  begin
    perform public.save_imported_sales(array[old], array[old], second_sale);
    raise exception 'a stale page was saved' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;

  -- The insert fails on its number, so the sale it would have replaced still counts.
  begin
    perform public.save_imported_sales(array(select id from public.sold_lots where undone_at is null), '{}', second_sale);
    raise exception 'one sale was saved twice' using errcode = 'ZZ001';
  exception when unique_violation then null;
  end;

  perform set_config('request.jwt.claim.sub', b::text, true);
  begin
    perform public.save_imported_sales(array[old], array[old], second_sale);
    raise exception 'another account''s sale was set aside' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;
  perform set_config('request.jwt.claim.sub', a::text, true);
  if (select count(*) from public.sold_lots where undone_at is null) <> 1 then raise exception 'a refused save changed a sale'; end if;
end $$;

-- A part sale of a pretend holding: 15 of 20, over two purchases, at 120 with a commission of 3.
do $$
declare
  a constant uuid := '71640000-0000-4000-8000-000000000001';
  b constant uuid := '71640000-0000-4000-8000-000000000002';
  account constant uuid := '71640000-0000-4000-8000-0000000000a1';
  t1 constant uuid := '71640000-0000-4000-8000-0000000000b1';
  t2 constant uuid := '71640000-0000-4000-8000-0000000000b2';
  ask constant uuid := '71640000-0000-4000-8000-0000000000c1';
  original jsonb;
  pieces jsonb;
  answer jsonb;
  bad jsonb;
begin
  insert into public.paper_accounts (id, user_id, name, currency) values (account, a, 'Practice', 'USD');
  insert into public.paper_positions (user_id, paper_account_id, symbol, quantity, average_price) values (a, account, 'ZZUSA', 20, 105);
  insert into public.paper_trades (id, user_id, paper_account_id, symbol, entry_time, entry_price, quantity, fees) values
    (t1, a, account, 'ZZUSA', '2026-01-05 15:00+00', 100, 10, 3), (t2, a, account, 'ZZUSA', '2026-02-05 15:00+00', 110, 10, 3);
  original := jsonb_build_array(
    jsonb_build_object('id', t1, 'quantity', 10, 'fees', 3, 'price', 100, 'entered', '2026-01-05T15:00:00+00:00', 'factor', 1),
    jsonb_build_object('id', t2, 'quantity', 10, 'fees', 3, 'price', 110, 'entered', '2026-02-05T15:00:00+00:00', 'factor', 1));
  pieces := jsonb_build_array(
    jsonb_build_object('id', t1, 'sold', 10, 'sold_original', 10, 'purchase_fee', 3, 'sale_fee', 2, 'pnl', 195),
    jsonb_build_object('id', t2, 'sold', 5, 'sold_original', 5, 'purchase_fee', 1.5, 'sale_fee', 1, 'pnl', 47.5));

  -- A profit that does not follow from the saved purchases is refused, and nothing before it is kept.
  bad := jsonb_set(pieces, '{1,pnl}', '9999');
  begin
    perform public.save_practice_sale(account, 'ZZUSA', ask, 120, 15, 3, 20, original, bad);
    raise exception 'a made-up profit was saved' using errcode = 'ZZ001';
  exception when sqlstate '22023' then null;
  end;
  if exists (select 1 from public.paper_orders where paper_account_id = account) or exists (select 1 from public.paper_trades where paper_account_id = account and exit_time is not null) then raise exception 'part of a refused sale was kept'; end if;

  perform set_config('request.jwt.claim.sub', b::text, true);
  begin
    perform public.save_practice_sale(account, 'ZZUSA', ask, 120, 15, 3, 20, original, pieces);
    raise exception 'another account''s shares were sold' using errcode = 'ZZ001';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', a::text, true);

  answer := public.save_practice_sale(account, 'ZZUSA', ask, 120, 15, 3, 20, original, pieces);
  if answer ->> 'saved' <> 'true' or (answer ->> 'quantity')::numeric <> 15 then raise exception 'the sale was not saved: %', answer; end if;
  if (select (quantity, average_price) from public.paper_positions where paper_account_id = account) is distinct from (5::numeric, 110::numeric) then raise exception 'what is left is wrong'; end if;
  if (select (sum(quantity), sum(fees), sum(realised_pnl)) from public.paper_trades where paper_account_id = account and exit_time is not null) is distinct from (15::numeric, 4.5::numeric, 242.5::numeric) then raise exception 'the sold pieces are wrong'; end if;
  if (select (quantity, fees) from public.paper_trades where id = t2 and exit_time is null) is distinct from (5::numeric, 1.5::numeric) then raise exception 'the purchase still held is wrong'; end if;

  -- The same press again, then an old page with a new press.
  begin
    perform public.save_practice_sale(account, 'ZZUSA', ask, 120, 15, 3, 20, original, pieces);
    raise exception 'one press sold twice' using errcode = 'ZZ001';
  exception when unique_violation then null;
  end;
  begin
    perform public.save_practice_sale(account, 'ZZUSA', gen_random_uuid(), 120, 15, 3, 20, original, pieces);
    raise exception 'a stale page was sold' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;
  if (select quantity from public.paper_positions where paper_account_id = account) <> 5 then raise exception 'a refused sale changed the position'; end if;
end $$;

-- Which buy a part sale came from, and the index price at it (170). Only the server writes it, and only its owner reads it.
reset role;
insert into public.paper_part_sales (paper_trade_id, idea_trade_id, user_id, index_exit_price)
select id, '71640000-0000-4000-8000-0000000000b2', user_id, 612.5 from public.paper_trades
where paper_account_id = '71640000-0000-4000-8000-0000000000a1' and exit_time is not null and id <> '71640000-0000-4000-8000-0000000000b1';
set local role authenticated;
do $$
declare
  a constant uuid := '71640000-0000-4000-8000-000000000001';
  b constant uuid := '71640000-0000-4000-8000-000000000002';
  n integer;
begin
  perform set_config('request.jwt.claim.sub', a::text, true);
  if (select count(*) from public.paper_part_sales) <> 1 then raise exception 'the owner cannot read their part sale'; end if;
  begin
    update public.paper_part_sales set index_exit_price = 1;
    raise exception 'a signed-in account changed an index price' using errcode = 'ZZ001';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.paper_part_sales (paper_trade_id, idea_trade_id, user_id) values ('71640000-0000-4000-8000-0000000000b1', '71640000-0000-4000-8000-0000000000b2', a);
    raise exception 'a signed-in account wrote a part sale' using errcode = 'ZZ001';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', b::text, true);
  if exists (select 1 from public.paper_part_sales) then raise exception 'another account''s part sale can be read'; end if;
  delete from public.paper_part_sales;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'another account''s part sale was removed'; end if;
  perform set_config('request.jwt.claim.sub', a::text, true);
end $$;
reset role;
delete from public.paper_trades where id = '71640000-0000-4000-8000-0000000000b2';
do $$ begin
  if exists (select 1 from public.paper_part_sales) then raise exception 'a part sale outlived the buy it came from'; end if;
end $$;

-- A whole sale (174). First a waiting order sells the older of two purchases, then the rest is sold by hand.
set local role authenticated;
do $$
declare
  a constant uuid := '71640000-0000-4000-8000-000000000001';
  b constant uuid := '71640000-0000-4000-8000-000000000002';
  account constant uuid := '71640000-0000-4000-8000-0000000000a1';
  t1 constant uuid := '71640000-0000-4000-8000-0000000000d1';
  t2 constant uuid := '71640000-0000-4000-8000-0000000000d2';
  waits constant uuid := '71640000-0000-4000-8000-0000000000e1';
  later constant uuid := '71640000-0000-4000-8000-0000000000e2';
  reached constant timestamptz := '2026-03-05 21:00+00';
  lots jsonb;
  rest jsonb;
begin
  insert into public.paper_positions (user_id, paper_account_id, symbol, quantity, average_price) values (a, account, 'ZZTWO', 15, 103.3333);
  insert into public.paper_trades (id, user_id, paper_account_id, symbol, entry_time, entry_price, quantity, fees) values
    (t1, a, account, 'ZZTWO', '2026-01-05 15:00+00', 100, 10, 3), (t2, a, account, 'ZZTWO', '2026-02-05 15:00+00', 110, 5, 3);
  insert into public.paper_orders (id, user_id, paper_account_id, symbol, side, order_type, quantity, stop_price, status, filled_at) values
    (waits, a, account, 'ZZTWO', 'sell', 'stop', 10, 90, 'open', reached), (later, a, account, 'ZZTWO', 'sell', 'limit', 5, 150, 'open', null);
  lots := jsonb_build_array(
    jsonb_build_object('id', t1, 'quantity', 10, 'fees', 3, 'price', 100, 'entered', '2026-01-05T15:00:00+00:00', 'sold', true, 'pnl', -106),
    jsonb_build_object('id', t2, 'quantity', 5, 'fees', 3, 'price', 110, 'entered', '2026-02-05T15:00:00+00:00', 'sold', false, 'pnl', null));

  perform set_config('request.jwt.claim.sub', b::text, true);
  begin
    perform public.save_practice_close(account, 'ZZTWO', 90, 10, lots, waits, reached);
    raise exception 'another account''s shares were sold' using errcode = 'ZZ001';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', a::text, true);

  -- The last write is refused, a purchase was missed, and one is not as it was read: each keeps nothing.
  begin
    perform public.save_practice_close(account, 'ZZTWO', 90, 10, lots, gen_random_uuid(), reached);
    raise exception 'a sale was kept for an order that is not there' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;
  begin
    perform public.save_practice_close(account, 'ZZTWO', 90, 10, lots - 1, waits, reached);
    raise exception 'a purchase nobody read was passed over' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;
  begin
    perform public.save_practice_close(account, 'ZZTWO', 90, 10, jsonb_set(lots, '{1,quantity}', '6'), waits, reached);
    raise exception 'a stale purchase was sold' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;
  begin
    perform public.save_practice_close(account, 'ZZTWO', 90, 10, lots);
    raise exception 'a sale by hand left shares behind' using errcode = 'ZZ001';
  exception when sqlstate '22023' then null;
  end;
  if exists (select 1 from public.paper_trades where id in (t1, t2) and exit_time is not null) or (select quantity from public.paper_positions where paper_account_id = account and symbol = 'ZZTWO') <> 15
    or (select count(*) from public.paper_orders where id in (waits, later) and status = 'open') <> 2 then raise exception 'part of a refused whole sale was kept'; end if;

  perform public.save_practice_close(account, 'ZZTWO', 90, 10, lots, waits, reached);
  if (select (exit_time, exit_price, realised_pnl, exit_reason) from public.paper_trades where id = t1) is distinct from (reached, 90::numeric, -106::numeric, 'order:' || waits) then raise exception 'the order''s sale is wrong'; end if;
  if (select (quantity, average_price) from public.paper_positions where paper_account_id = account and symbol = 'ZZTWO') is distinct from (5::numeric, 110::numeric) then raise exception 'what the order left is wrong'; end if;
  if (select (status, filled_at) from public.paper_orders where id = waits) is distinct from ('filled'::text, reached) then raise exception 'the order was not completed with its sale'; end if;
  if (select status from public.paper_orders where id = later) <> 'open' then raise exception 'one order''s sale ended another'; end if;

  -- By hand, with a result that is not known.
  rest := jsonb_build_array(jsonb_set(lots -> 1, '{sold}', 'true'));
  perform public.save_practice_close(account, 'ZZTWO', 120, 5, rest);
  if exists (select 1 from public.paper_positions where paper_account_id = account and symbol = 'ZZTWO') then raise exception 'sold shares are still held'; end if;
  if (select (exit_price, realised_pnl, exit_reason) from public.paper_trades where id = t2) is distinct from (120::numeric, null::numeric, 'manual_close'::text) then raise exception 'the sale by hand is wrong'; end if;
  if (select status from public.paper_orders where id = later) <> 'cancelled' then raise exception 'an order still waits on shares that were sold'; end if;
  if (select count(*) from public.paper_orders where paper_account_id = account and symbol = 'ZZTWO' and reason_code = 'manual_close' and quantity = 5) <> 1 then raise exception 'the sale by hand has no line'; end if;
  begin
    perform public.save_practice_close(account, 'ZZTWO', 120, 5, rest);
    raise exception 'one holding was sold twice' using errcode = 'ZZ001';
  exception when sqlstate '40001' then null;
  end;
end $$;
reset role;

rollback;
