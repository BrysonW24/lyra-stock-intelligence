-- paper-trade-came-from.sql - run by migrate-from-zero.sh after the migrations (157).
-- Proven on a database built from the migrations:
--   1. A signed-in account can keep a try from a message's link, and from every place allowed before it.
--   2. A place not on the list is still refused, and leaves nothing behind.
--   3. There is one rule on came_from, and 157 run a second time leaves the same one and every row as it was.
--   4. The undo keeps every row: a link's becomes 'message', the rest stay as they were, and 'message_link' is refused.
--      157 can then be run again.
-- Fixtures use a fixed UUID of their own, so they never collide with another script's rows.

set client_min_messages = warning;

delete from public.profiles where id = '15700000-0000-4000-8000-00000000000a';
delete from auth.users where id = '15700000-0000-4000-8000-00000000000a';
insert into auth.users (id, email) values ('15700000-0000-4000-8000-00000000000a', 'link-a@example.test') on conflict (id) do nothing;
insert into public.profiles (id, email, display_name) values ('15700000-0000-4000-8000-00000000000a', 'link-a@example.test', 'Link A') on conflict (id) do nothing;
insert into public.paper_accounts (id, user_id, name) values ('15700000-0000-4000-8000-0000000000aa', '15700000-0000-4000-8000-00000000000a', 'Practice A');

grant select on public.paper_accounts to authenticated;
grant select, insert, update, delete on public.paper_trades, public.paper_positions, public.paper_orders to authenticated;

-- How a try is saved by the app: as the signed-in account, through save_paper_fill.
create or replace function pg_temp.try_from(place text) returns void language plpgsql as $$
begin
  perform public.save_paper_fill('15700000-0000-4000-8000-0000000000aa', 'from-' || place, 'TST', 1, 10, 0, 0, 'idea', null, null, null,
    jsonb_build_object('came_from', place));
end $$;
create or replace function pg_temp.refused(place text) returns boolean language plpgsql as $$
begin
  perform pg_temp.try_from(place);
  return false;
exception when check_violation then
  return true;
end $$;
create or replace function pg_temp.rules() returns int language sql as $$
  select count(*)::int from pg_constraint
  where conrelid = 'public.paper_trade_ideas'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%came_from%'
$$;

-- 1 and 2.
set role authenticated;
select set_config('request.jwt.claim.sub', '15700000-0000-4000-8000-00000000000a', false);
do $$ declare place text; n int; begin
  foreach place in array array['stock_page', 'radar', 'small_caps', 'ask', 'message', 'plan', 'own_idea', 'goal_card', 'message_link'] loop
    perform pg_temp.try_from(place);
    if not exists (select 1 from public.paper_trade_ideas i join public.paper_trades t on t.id = i.paper_trade_id
      where t.source_order_id = 'from-' || place and i.came_from = place) then raise exception 'came_from: a try from % was not kept as that', place; end if;
  end loop;
  foreach place in array array['somewhere', 'Message_link', ''] loop
    if not pg_temp.refused(place) then raise exception 'came_from: "%" was taken', place; end if;
  end loop;
  select count(*) into n from public.paper_trades;
  if n <> 9 then raise exception 'came_from: % trades, expected 9: a refused try left one behind', n; end if;
end $$;
reset role;

create temp table before_157 as select paper_trade_id, came_from from public.paper_trade_ideas;

-- 3.
\ir ../supabase/migrations/157_paper_trade_ideas_message_link.sql
do $$ begin
  if pg_temp.rules() <> 1 then raise exception '157 twice: % rules on came_from, expected 1', pg_temp.rules(); end if;
  if exists (select 1 from before_157 b full join public.paper_trade_ideas i using (paper_trade_id) where i.came_from is distinct from b.came_from) then
    raise exception '157 twice: a saved row changed';
  end if;
end $$;

-- 4. Run twice, as someone unsure whether it worked would.
\ir undo-157-message-link.sql
\ir undo-157-message-link.sql
do $$ begin
  if pg_temp.rules() <> 1 then raise exception 'undo: % rules on came_from, expected 1', pg_temp.rules(); end if;
  if exists (select 1 from before_157 b full join public.paper_trade_ideas i using (paper_trade_id)
    where i.came_from is distinct from case b.came_from when 'message_link' then 'message' else b.came_from end) then
    raise exception 'undo: a row was lost, or changed to something other than the page it was tried on';
  end if;
end $$;
delete from public.paper_trades where source_order_id = 'from-message_link' and user_id = '15700000-0000-4000-8000-00000000000a';
set role authenticated;
do $$ begin
  if not pg_temp.refused('message_link') then raise exception 'undo: message_link was still taken'; end if;
end $$;
reset role;
\ir ../supabase/migrations/157_paper_trade_ideas_message_link.sql
set role authenticated;
do $$ begin
  if pg_temp.refused('message_link') then raise exception '157 after its undo: message_link was refused'; end if;
end $$;
reset role;

drop table before_157;
delete from public.profiles where id = '15700000-0000-4000-8000-00000000000a';
delete from auth.users where id = '15700000-0000-4000-8000-00000000000a';
\echo 'paper-trade-came-from OK - a try from a message''s link is kept as one, and the undo keeps every row'
