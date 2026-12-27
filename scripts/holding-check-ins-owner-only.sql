-- holding-check-ins-owner-only.sql - run by migrate-from-zero.sh after the migrations (161).
-- A person's check-ins on what they hold are theirs alone. Proven on a database built from the migrations, as the
-- `authenticated` role with a JWT sub, where row access actually applies:
--   1. The owner can save, change, read and delete theirs, and holds one a holding a day.
--   2. The table refuses a level outside 1 to 5 and a reason longer than a line.
--   3. One account cannot read, add, change, hand over or remove another's.
--   4. A caller with no account sees nothing.
--   5. Deleting the account deletes its check-ins.
-- Fixtures use fixed UUIDs of their own, so they never collide with another script's rows.

set client_min_messages = warning;

delete from public.profiles where id in ('16100000-0000-4000-8000-00000000000a', '16100000-0000-4000-8000-00000000000b');
delete from auth.users where id in ('16100000-0000-4000-8000-00000000000a', '16100000-0000-4000-8000-00000000000b');
insert into auth.users (id, email) values
  ('16100000-0000-4000-8000-00000000000a', 'checkin-a@example.test'),
  ('16100000-0000-4000-8000-00000000000b', 'checkin-b@example.test')
on conflict (id) do nothing;
insert into public.profiles (id, email, display_name) values
  ('16100000-0000-4000-8000-00000000000a', 'checkin-a@example.test', 'Check-in A'),
  ('16100000-0000-4000-8000-00000000000b', 'checkin-b@example.test', 'Check-in B')
on conflict (id) do nothing;

insert into public.holding_check_ins (user_id, symbol, day, level, reason) values ('16100000-0000-4000-8000-00000000000b', 'TSTB', '2026-12-01', 2, 'made up');

-- What Supabase grants a signed-in account on every public table; the plain database here has to be told.
grant select, insert, update, delete on public.holding_check_ins to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub', '16100000-0000-4000-8000-00000000000a', false);

-- 1. The owner's own check-ins.
do $$ declare n int; begin
  insert into public.holding_check_ins (user_id, symbol, day, level, reason) values (auth.uid(), 'TSTA', '2026-12-01', 4, 'first');
  insert into public.holding_check_ins (user_id, symbol, day, level, reason) values (auth.uid(), 'TSTA', '2026-12-01', 3, 'changed')
    on conflict (user_id, symbol, day) do update set level = excluded.level, reason = excluded.reason;
  insert into public.holding_check_ins (user_id, symbol, day, level) values (auth.uid(), 'TSTA', '2026-12-02', 5);
  select count(*) into n from public.holding_check_ins;
  if n <> 2 then raise exception 'owner: sees % rows, expected their own 2', n; end if;
  select level into n from public.holding_check_ins where day = '2026-12-01';
  if n <> 3 then raise exception 'owner: the level reads %, expected the changed 3', n; end if;
end $$;

-- 2. Answers that make no sense.
do $$ declare bad int; begin
  foreach bad in array array[0, -1, 6, 100] loop
    begin
      update public.holding_check_ins set level = bad where user_id = auth.uid();
    exception when check_violation then
      continue;
    end;
    raise exception 'refusals: the table took a level of %', bad;
  end loop;
  begin
    update public.holding_check_ins set reason = repeat('a', 121) where user_id = auth.uid();
    raise exception 'refusals: the table took a reason of 121 letters';
  exception when check_violation then null;
  end;
end $$;

-- 3. Another account's check-ins.
do $$ declare n int; begin
  update public.holding_check_ins set level = 1 where user_id = '16100000-0000-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'fence: A changed B''s check-in'; end if;
  delete from public.holding_check_ins where user_id = '16100000-0000-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'fence: A removed B''s check-in'; end if;
  begin
    update public.holding_check_ins set user_id = '16100000-0000-4000-8000-00000000000b' where user_id = auth.uid();
    raise exception 'fence: A handed a check-in to B';
  exception when insufficient_privilege then null;
  end;
  -- The owner can delete their own, and only theirs go.
  delete from public.holding_check_ins;
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'owner: deleting their check-ins removed % rows, expected 2', n; end if;
  begin
    insert into public.holding_check_ins (user_id, symbol, day, level) values ('16100000-0000-4000-8000-00000000000b', 'TSTB', '2026-12-03', 5);
    raise exception 'fence: A checked in under B''s name';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 4. No account.
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  if exists (select 1 from public.holding_check_ins) then raise exception 'no account: a check-in can be read'; end if;
end $$;

reset role;
do $$ begin
  if not (select relrowsecurity from pg_class where oid = 'public.holding_check_ins'::regclass) then
    raise exception 'holding_check_ins has row level security switched off';
  end if;
  if (select level from public.holding_check_ins where user_id = '16100000-0000-4000-8000-00000000000b') is distinct from 2 then
    raise exception 'fence: B''s check-in did not come through untouched';
  end if;
end $$;

-- 5. The check-ins go with the account.
delete from public.profiles where id in ('16100000-0000-4000-8000-00000000000a', '16100000-0000-4000-8000-00000000000b');
do $$ begin
  if exists (select 1 from public.holding_check_ins where user_id::text like '16100000-%') then raise exception 'a deleted account left its check-ins behind'; end if;
end $$;
delete from auth.users where id in ('16100000-0000-4000-8000-00000000000a', '16100000-0000-4000-8000-00000000000b');
\echo 'holding-check-ins-owner-only OK - a reader''s own check-ins are theirs alone'
