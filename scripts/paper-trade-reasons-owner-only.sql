-- paper-trade-reasons-owner-only.sql - run by migrate-from-zero.sh after the migrations (172).
-- Proven on a database built from the migrations, as the `authenticated` role with a JWT sub:
--   1. A reader keeps one reason and one review a trade, as written, and cannot change either or set its time.
--   2. A row that answers nothing, or whose words and choice disagree, is refused.
--   3. A reason cannot be added a day after the buy. A review can.
--   4. One account cannot read, add to or remove another's. A caller with no account can do nothing.
--   5. Both go with the trade.

set client_min_messages = warning;

delete from public.profiles where id in ('17200000-0000-4000-8000-00000000000a', '17200000-0000-4000-8000-00000000000b');
delete from auth.users where id in ('17200000-0000-4000-8000-00000000000a', '17200000-0000-4000-8000-00000000000b');
insert into auth.users (id, email) values
  ('17200000-0000-4000-8000-00000000000a', 'reason-a@example.test'),
  ('17200000-0000-4000-8000-00000000000b', 'reason-b@example.test')
on conflict (id) do nothing;
insert into public.profiles (id, email, display_name) values
  ('17200000-0000-4000-8000-00000000000a', 'reason-a@example.test', 'Reason A'),
  ('17200000-0000-4000-8000-00000000000b', 'reason-b@example.test', 'Reason B')
on conflict (id) do nothing;
insert into public.paper_accounts (id, user_id, name) values
  ('17200000-0000-4000-8000-0000000000aa', '17200000-0000-4000-8000-00000000000a', 'Practice A'),
  ('17200000-0000-4000-8000-0000000000bb', '17200000-0000-4000-8000-00000000000b', 'Practice B');
insert into public.paper_trades (id, user_id, paper_account_id, symbol, quantity, entry_price, created_at) values
  ('17200000-0000-4000-8000-0000000000a1', '17200000-0000-4000-8000-00000000000a', '17200000-0000-4000-8000-0000000000aa', 'TST', 1, 5, now()),
  ('17200000-0000-4000-8000-0000000000a2', '17200000-0000-4000-8000-00000000000a', '17200000-0000-4000-8000-0000000000aa', 'TST', 1, 5, now()),
  ('17200000-0000-4000-8000-0000000000a3', '17200000-0000-4000-8000-00000000000a', '17200000-0000-4000-8000-0000000000aa', 'OLD', 1, 5, now() - interval '2 days'),
  ('17200000-0000-4000-8000-0000000000b1', '17200000-0000-4000-8000-00000000000b', '17200000-0000-4000-8000-0000000000bb', 'TST', 1, 5, now());
insert into public.paper_trade_reasons (paper_trade_id, user_id, why) values
  ('17200000-0000-4000-8000-0000000000b1', '17200000-0000-4000-8000-00000000000b', 'B''s own words');

-- What Supabase grants a signed-in account on every public table; the plain database here has to be told.
grant select, insert, update, delete on public.paper_trades to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub', '17200000-0000-4000-8000-00000000000a', false);

-- 1. Once, as written.
insert into public.paper_trade_reasons (paper_trade_id, user_id, why, wrong_if, wrong_words, look_again_days) values
  ('17200000-0000-4000-8000-0000000000a1', auth.uid(), 'More people are trading it', 'own', 'Sales fall', 60);
insert into public.paper_trade_reviews (paper_trade_id, user_id, would_change, note) values
  ('17200000-0000-4000-8000-0000000000a1', auth.uid(), 'too_soon', 'Wait for one up day first.');
do $$ declare bad text; begin
  begin
    insert into public.paper_trade_reasons (paper_trade_id, user_id, why) values ('17200000-0000-4000-8000-0000000000a1', auth.uid(), 'Something else');
    raise exception 'once: a second reason was kept for one trade';
  exception when unique_violation then null;
  end;
  foreach bad in array array[
    'update public.paper_trade_reasons set why = ''changed later''',
    'update public.paper_trade_reviews set would_change = ''nothing''',
    'insert into public.paper_trade_reasons (paper_trade_id, user_id, why, written_at) values (''17200000-0000-4000-8000-0000000000a2'', auth.uid(), ''why'', now())',
    'insert into public.paper_trade_reviews (paper_trade_id, user_id, would_change, reviewed_at) values (''17200000-0000-4000-8000-0000000000a2'', auth.uid(), ''luck'', now())'
  ] loop
    begin
      execute bad;
      raise exception 'rights: a signed-in account could run: %', bad;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

-- 2. What a row may hold.
do $$ declare bad record; n int; begin
  for bad in
    select * from (values
      ('nothing answered', null, null, null, null),
      ('own words with none given', null, 'own', null, null),
      ('words beside another choice', null, 'fund', 'Sales fall', null),
      ('words with no choice', 'why', null, 'Sales fall', null),
      ('a choice Lyra does not have', null, 'moon', null, null),
      ('a day Lyra does not check', null, null, null, 30),
      ('a reason of spaces', '   ', null, null, null),
      ('a reason over 300 letters', repeat('a', 301), null, null, null)
    ) as t(what, why, wrong_if, words, days)
  loop
    begin
      insert into public.paper_trade_reasons (paper_trade_id, user_id, why, wrong_if, wrong_words, look_again_days)
      values ('17200000-0000-4000-8000-0000000000a2', auth.uid(), bad.why, bad.wrong_if, bad.words, bad.days::smallint);
    exception when check_violation then
      continue;
    end;
    raise exception 'refusals: a reason was kept with %', bad.what;
  end loop;
  begin
    insert into public.paper_trade_reviews (paper_trade_id, user_id, would_change) values ('17200000-0000-4000-8000-0000000000a2', auth.uid(), 'everything');
    raise exception 'refusals: a review was kept with a choice Lyra does not have';
  exception when check_violation then null;
  end;
  select count(*) into n from public.paper_trade_reasons;
  if n <> 1 then raise exception 'refusals: % reasons, expected 1', n; end if;
end $$;

-- 3. Before the result, not after it.
do $$ begin
  insert into public.paper_trade_reasons (paper_trade_id, user_id, why) values ('17200000-0000-4000-8000-0000000000a3', auth.uid(), 'I knew it');
  raise exception 'late: a reason was written two days after the buy';
exception when insufficient_privilege then null;
end $$;
insert into public.paper_trade_reviews (paper_trade_id, user_id, would_change) values ('17200000-0000-4000-8000-0000000000a3', auth.uid(), 'nothing');

-- 4. Another account's, and no account.
do $$ declare n int; begin
  select count(*) into n from public.paper_trade_reasons where user_id <> auth.uid();
  if n <> 0 then raise exception 'fence: A can read B''s reasons'; end if;
  delete from public.paper_trade_reasons where paper_trade_id = '17200000-0000-4000-8000-0000000000b1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'fence: A removed B''s reason'; end if;
  begin
    insert into public.paper_trade_reviews (paper_trade_id, user_id, would_change) values ('17200000-0000-4000-8000-0000000000b1', auth.uid(), 'luck');
    raise exception 'fence: A put a review on B''s trade';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  if exists (select 1 from public.paper_trade_reasons) or exists (select 1 from public.paper_trade_reviews) then raise exception 'no account: words can be read'; end if;
end $$;
reset role;
do $$ declare t text; begin
  foreach t in array array['public.paper_trade_reasons', 'public.paper_trade_reviews'] loop
    if has_table_privilege('anon', t, 'select') then raise exception '% can be read with no account', t; end if;
    if not (select relrowsecurity from pg_class where oid = t::regclass) then raise exception '% has row level security switched off', t; end if;
  end loop;
end $$;

-- 5. With the trade.
delete from public.paper_trades where id = '17200000-0000-4000-8000-0000000000a1';
do $$ begin
  if exists (select 1 from public.paper_trade_reasons where paper_trade_id = '17200000-0000-4000-8000-0000000000a1')
    or exists (select 1 from public.paper_trade_reviews where paper_trade_id = '17200000-0000-4000-8000-0000000000a1') then
    raise exception 'words outlived their trade';
  end if;
  if not exists (select 1 from public.paper_trade_reasons where paper_trade_id = '17200000-0000-4000-8000-0000000000b1') then
    raise exception 'another person''s reason went too';
  end if;
end $$;

delete from public.profiles where id in ('17200000-0000-4000-8000-00000000000a', '17200000-0000-4000-8000-00000000000b');
delete from auth.users where id in ('17200000-0000-4000-8000-00000000000a', '17200000-0000-4000-8000-00000000000b');
\echo 'paper-trade-reasons-owner-only OK - a reason and a review are kept once, as written, for their owner alone'
