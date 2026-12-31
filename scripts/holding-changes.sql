-- holding-changes.sql - run by migrate-from-zero.sh after the migrations (175).
-- Proven on a database built from the migrations, as the `authenticated` role with a JWT sub. Made-up figures only.
--   1. A purchase is kept as it was saved, and a correction in place keeps the figures it wrote over.
--   2. A note, a stop or the same figures again write nothing. Closing, opening again and removing each write one row.
--   3. The real saves are covered: setup, and a correction from a statement. A refused save leaves nothing.
--   4. A holding saved before the table existed keeps what it was at its next change.
--   5. One account cannot read another's. No account, the server included, can write, change or remove a row.
--   6. The rows go with their account, and only with it.

set client_min_messages = warning;

delete from public.profiles where id in ('17500000-0000-4000-8000-00000000000a', '17500000-0000-4000-8000-00000000000b');
delete from auth.users where id in ('17500000-0000-4000-8000-00000000000a', '17500000-0000-4000-8000-00000000000b');
insert into auth.users (id, email) values
  ('17500000-0000-4000-8000-00000000000a', 'kept-a@example.test'),
  ('17500000-0000-4000-8000-00000000000b', 'kept-b@example.test')
on conflict (id) do nothing;
insert into public.profiles (id, email, display_name) values
  ('17500000-0000-4000-8000-00000000000a', 'kept-a@example.test', 'Kept A'),
  ('17500000-0000-4000-8000-00000000000b', 'kept-b@example.test', 'Kept B')
on conflict (id) do nothing;
insert into public.stock_tickers (symbol, company_name) values
  ('KEPTONE', 'Kept One'), ('KEPTTWO', 'Kept Two'), ('KEPTSIX', 'Kept Six'), ('KEPTOLD', 'Kept Old')
on conflict (symbol) do nothing;

-- Saved before the table was there: the same as a holding saved with its trigger switched off.
alter table public.portfolio_positions disable trigger keep_holding_change;
insert into public.portfolio_positions (id, user_id, symbol, quantity, average_buy_price, brokerage_fee, purchase_date, currency) values
  ('17500000-0000-4000-8000-0000000000a9', '17500000-0000-4000-8000-00000000000a', 'KEPTOLD', 7, 30, 5, '2026-02-02', 'USD');
alter table public.portfolio_positions enable trigger keep_holding_change;
insert into public.portfolio_positions (id, user_id, symbol, quantity, average_buy_price, currency) values
  ('17500000-0000-4000-8000-0000000000b1', '17500000-0000-4000-8000-00000000000b', 'KEPTONE', 3, 11, 'USD');

-- What Supabase grants a signed-in account on this table; the plain database here has to be told.
grant select, insert, update, delete on public.portfolio_positions to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub', '17500000-0000-4000-8000-00000000000a', false);

-- 1. As it was saved, and then corrected in place.
insert into public.portfolio_positions (id, user_id, symbol, quantity, average_buy_price, brokerage_fee, purchase_date, currency) values
  ('17500000-0000-4000-8000-0000000000a1', auth.uid(), 'KEPTONE', 10, 20.5, 9.5, '2026-03-04', 'USD');
update public.portfolio_positions set quantity = 12, average_buy_price = 21, purchase_date = '2026-03-05' where id = '17500000-0000-4000-8000-0000000000a1';
do $$ declare
  one public.holding_changes; two public.holding_changes;
  first_saved constant jsonb := '{"symbol":"KEPTONE","quantity":10,"average_buy_price":20.5,"brokerage_fee":9.5,"purchase_date":"2026-03-04","currency":"USD","is_active":true}';
begin
  select * into one from public.holding_changes where position_id = '17500000-0000-4000-8000-0000000000a1' order by id limit 1;
  select * into two from public.holding_changes where position_id = '17500000-0000-4000-8000-0000000000a1' order by id offset 1 limit 1;
  if one.what is distinct from 'added' or one.before is not null or one.after is distinct from first_saved or one.symbol <> 'KEPTONE' or one.user_id <> auth.uid() then
    raise exception 'purchase: not kept as it was saved: %', one;
  end if;
  if two.what is distinct from 'changed' or two.before is distinct from first_saved
    or two.after is distinct from (first_saved || '{"quantity":12,"average_buy_price":21,"purchase_date":"2026-03-05"}'::jsonb) then
    raise exception 'correction: the figures it wrote over were not kept: %', two;
  end if;
  if two.changed_at < one.changed_at then raise exception 'order: the correction is timed before the purchase'; end if;
end $$;

-- 2. What is a change to a purchase, and what is not.
update public.portfolio_positions set notes = 'a made-up note', stop_loss_price = 15, take_profit_price = 40, updated_at = now() where id = '17500000-0000-4000-8000-0000000000a1';
update public.portfolio_positions set quantity = 12.0, average_buy_price = 21.00 where id = '17500000-0000-4000-8000-0000000000a1';
do $$ begin
  if (select count(*) from public.holding_changes where position_id = '17500000-0000-4000-8000-0000000000a1') <> 2 then
    raise exception 'no change: a note, a stop or the same figures wrote a row';
  end if;
end $$;
update public.portfolio_positions set is_active = false where id = '17500000-0000-4000-8000-0000000000a1';
update public.portfolio_positions set is_active = true where id = '17500000-0000-4000-8000-0000000000a1';
update public.portfolio_positions set average_buy_price = null where id = '17500000-0000-4000-8000-0000000000a1';
delete from public.portfolio_positions where id = '17500000-0000-4000-8000-0000000000a1';
do $$ declare said text; last_row public.holding_changes; begin
  select string_agg(what, ' ' order by id) into said from public.holding_changes where position_id = '17500000-0000-4000-8000-0000000000a1';
  if said is distinct from 'added changed closed reopened changed removed' then raise exception 'kinds: %', said; end if;
  select * into last_row from public.holding_changes where position_id = '17500000-0000-4000-8000-0000000000a1' order by id desc limit 1;
  if last_row.after is not null or (last_row.before ->> 'quantity')::numeric <> 12 or last_row.before -> 'average_buy_price' <> 'null'::jsonb then
    raise exception 'removed: what was there was not kept: %', last_row;
  end if;
end $$;

-- 3. The saves the app makes.
select public.add_holdings_if_absent('[{"symbol":"KEPTTWO","quantity":5,"average_buy_price":50,"purchase_date":"2026-04-01"}]') \g /dev/null
do $$ declare
  seen jsonb; rows_before int; rows_after int; old_lot uuid;
begin
  if (select count(*) from public.holding_changes where symbol = 'KEPTTWO' and what = 'added' and (after ->> 'quantity')::numeric = 5) <> 1 then
    raise exception 'setup: the purchase was not kept once';
  end if;
  select jsonb_agg(to_jsonb(p)) into seen from public.portfolio_positions p where p.user_id = auth.uid() and p.symbol = 'KEPTTWO';
  select id into old_lot from public.portfolio_positions where user_id = auth.uid() and symbol = 'KEPTTWO';
  select count(*) into rows_before from public.holding_changes;

  -- Refused part way: the page was shown other figures.
  begin
    perform public.replace_imported_holding('KEPTTWO', jsonb_set(seen, '{0,quantity}', '4'), '[{"quantity":6,"average_buy_price":49,"brokerage_fee":0,"purchase_date":"2026-04-02"}]');
    raise exception 'refused: a correction over other figures was saved';
  exception when serialization_failure then null;
  end;
  -- Refused after the old lot was closed: the second lot has no shares.
  begin
    perform public.replace_imported_holding('KEPTTWO', seen,
      '[{"quantity":6,"average_buy_price":49,"brokerage_fee":0,"purchase_date":"2026-04-02"},{"quantity":0,"average_buy_price":49,"brokerage_fee":0,"purchase_date":"2026-04-03"}]');
    raise exception 'refused: a lot of no shares was saved';
  exception when invalid_parameter_value then null;
  end;
  select count(*) into rows_after from public.holding_changes;
  if rows_after <> rows_before then raise exception 'refused: a save that did not happen left % rows', rows_after - rows_before; end if;

  perform public.replace_imported_holding('KEPTTWO', seen, '[{"quantity":6,"average_buy_price":49,"brokerage_fee":0,"purchase_date":"2026-04-02"}]');
  if not exists (select 1 from public.holding_changes where position_id = old_lot and what = 'closed' and (before ->> 'quantity')::numeric = 5 and (before ->> 'average_buy_price')::numeric = 50)
    or (select count(*) from public.holding_changes where symbol = 'KEPTTWO' and what = 'added') <> 2 then
    raise exception 'statement: the lot it replaced, or the one it added, was not kept';
  end if;
end $$;

-- 4. From before the table.
do $$ begin
  if exists (select 1 from public.holding_changes where symbol = 'KEPTOLD') then raise exception 'older: a row appeared with no change'; end if;
end $$;
update public.portfolio_positions set average_buy_price = 31 where id = '17500000-0000-4000-8000-0000000000a9';
do $$ begin
  if (select count(*) from public.holding_changes where symbol = 'KEPTOLD' and what = 'changed'
      and (before ->> 'average_buy_price')::numeric = 30 and (before ->> 'quantity')::numeric = 7 and (after ->> 'average_buy_price')::numeric = 31) <> 1 then
    raise exception 'older: what it was before its first change was not kept';
  end if;
end $$;

-- 5. Whose they are, and who may write.
do $$ declare bad text; begin
  if exists (select 1 from public.holding_changes where user_id <> auth.uid()) then raise exception 'fence: A can read B''s changes'; end if;
  foreach bad in array array[
    'insert into public.holding_changes (user_id, position_id, symbol, what, after) values (auth.uid(), gen_random_uuid(), ''KEPTSIX'', ''added'', ''{}'')',
    'update public.holding_changes set after = ''{}''',
    'delete from public.holding_changes',
    'truncate public.holding_changes'
  ] loop
    begin
      execute bad;
      raise exception 'rights: a signed-in account could run: %', bad;
    exception when insufficient_privilege then null;
    end;
  end loop;
  -- A holding put in another's name is refused by the holdings' own rules, so no row is written for them.
  begin
    insert into public.portfolio_positions (user_id, symbol, quantity, average_buy_price) values ('17500000-0000-4000-8000-00000000000b', 'KEPTSIX', 1, 1);
    raise exception 'fence: A saved a holding for B';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '', false) \g /dev/null
do $$ begin
  if exists (select 1 from public.holding_changes) then raise exception 'no account: changes can be read'; end if;
end $$;
reset role;
do $$ declare bad text; who text; begin
  if has_table_privilege('anon', 'public.holding_changes', 'select') then raise exception 'changes can be read with no account'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.holding_changes'::regclass) then raise exception 'row level security is switched off'; end if;
  foreach who in array array['service_role', 'authenticated'] loop
    if has_table_privilege(who, 'public.holding_changes', 'insert') or has_table_privilege(who, 'public.holding_changes', 'update') or has_table_privilege(who, 'public.holding_changes', 'delete') then
      raise exception '% can write changes', who;
    end if;
    if has_function_privilege(who, 'public.keep_holding_change()', 'execute') then raise exception '% can call the function that writes changes', who; end if;
  end loop;
  if exists (select 1 from public.holding_changes where symbol = 'KEPTSIX') then raise exception 'fence: a refused holding left a row'; end if;
  -- Even the database's own owner.
  foreach bad in array array['update public.holding_changes set symbol = ''X''', 'delete from public.holding_changes', 'truncate public.holding_changes'] loop
    begin
      execute bad;
    exception when raise_exception then
      if sqlerrm not like 'holding_changes is add only%' then raise; end if;
      continue;
    end;
    raise exception 'add only: the owner could run: %', bad;
  end loop;
end $$;

-- 6. With the account, and only with it. The holdings go in the same delete and write nothing on the way out.
delete from auth.users where id = '17500000-0000-4000-8000-00000000000a';
delete from public.profiles where id = '17500000-0000-4000-8000-00000000000a';
do $$ begin
  if exists (select 1 from public.holding_changes where user_id = '17500000-0000-4000-8000-00000000000a') then raise exception 'changes outlived their account'; end if;
  if (select count(*) from public.holding_changes where user_id = '17500000-0000-4000-8000-00000000000b') <> 1 then raise exception 'another account''s changes went too'; end if;
end $$;

delete from public.profiles where id = '17500000-0000-4000-8000-00000000000b';
delete from auth.users where id = '17500000-0000-4000-8000-00000000000b';
\echo 'holding-changes OK - a purchase and every change to it are kept, before and after, for their owner alone'
