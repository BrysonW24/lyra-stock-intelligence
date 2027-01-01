-- circle-destination-slots.sql - run by migrate-from-zero.sh after the migrations (165). As the service role: a slot is
-- kept once, another chat, day or slot is free, a stale token gives nothing back, and the right one does. No reader can
-- reach any of it. The hashes and tokens are made up, and nothing is left behind.

set client_min_messages = warning;

do $$
declare
  fn record;
  reader text;
  seen int := 0;
begin
  for fn in
    select p.oid, p.oid::regprocedure::text as sig, p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('reserve_circle_destination_slot', 'release_circle_destination_slot')
  loop
    seen := seen + 1;
    if fn.prosecdef then raise exception '% does not run as its caller', fn.sig; end if;
    foreach reader in array array['anon', 'authenticated'] loop
      if has_function_privilege(reader, fn.oid, 'execute') then raise exception '% can run %', reader, fn.sig; end if;
    end loop;
    if not has_function_privilege('service_role', fn.oid, 'execute') then raise exception 'the app cannot run %', fn.sig; end if;
  end loop;
  if seen <> 2 then raise exception 'expected 2 functions, found %', seen; end if;

  foreach reader in array array['anon', 'authenticated'] loop
    if has_table_privilege(reader, 'public.circle_destination_slots', 'select, insert, update, delete') then
      raise exception '% can reach circle_destination_slots', reader;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.circle_destination_slots'::regclass) then
    raise exception 'circle_destination_slots has no row level security';
  end if;
end $$;

begin;
set local role service_role;

do $$
declare
  chat constant text := repeat('a', 64);
  other constant text := repeat('b', 64);
  first constant uuid := '71650000-0000-4000-8000-000000000001';
  second constant uuid := '71650000-0000-4000-8000-000000000002';
begin
  if public.reserve_circle_destination_slot(chat, '2026-12-30', 'morning', first) is distinct from first then raise exception 'a free slot was not kept'; end if;
  if public.reserve_circle_destination_slot(chat, '2026-12-30', 'morning', second) is not null then raise exception 'a taken slot was given out again'; end if;
  if (select token from public.circle_destination_slots where destination_hash = chat) <> first then raise exception 'a refused sender replaced the holder'; end if;

  -- The refused sender's token gives back nothing.
  perform public.release_circle_destination_slot(second);
  if public.reserve_circle_destination_slot(chat, '2026-12-30', 'morning', second) is not null then raise exception 'a stale token gave the slot back'; end if;

  if public.reserve_circle_destination_slot(chat, '2026-12-30', 'evening', gen_random_uuid()) is null then raise exception 'another slot was refused'; end if;
  if public.reserve_circle_destination_slot(chat, '2026-12-31', 'morning', gen_random_uuid()) is null then raise exception 'another day was refused'; end if;
  if public.reserve_circle_destination_slot(other, '2026-12-30', 'morning', gen_random_uuid()) is null then raise exception 'another chat was refused'; end if;

  perform public.release_circle_destination_slot(first);
  if public.reserve_circle_destination_slot(chat, '2026-12-30', 'morning', second) is distinct from second then raise exception 'a slot given back could not be kept again'; end if;

  begin
    perform public.reserve_circle_destination_slot('12345', '2026-12-30', 'morning', gen_random_uuid());
    raise exception 'a plain chat id was saved' using errcode = 'ZZ001';
  exception when check_violation then null;
  end;
  begin
    perform public.reserve_circle_destination_slot(chat, '2026-12-30', 'midnight', gen_random_uuid());
    raise exception 'an unknown slot was saved' using errcode = 'ZZ001';
  exception when check_violation then null;
  end;
end $$;

rollback;
