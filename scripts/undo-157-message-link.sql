-- undo-157-message-link.sql - takes migration 157 back. Run by hand, and only if 157 has to go.
--
-- ROWS ALREADY SAVED AS 'message_link' ARE KEPT. Each becomes 'message', which Track Record calls "Test an idea": still
-- true, since the link opened that page. What is lost for good is that a message brought them there, so if that may be
-- wanted later, first keep the list: select paper_trade_id from public.paper_trade_ideas where came_from = 'message_link';
-- No other row and no other column is changed. No trade, position, price or result is touched.
--
-- ORDER: first take the code that saves 'message_link' off the live app, then run this. The other way round, a try from a
-- message's link is refused until the code has gone.
-- One statement, so it happens whole or not at all, and no row can be saved between its steps. It waits 5 seconds at most
-- for the table. Run twice, it changes nothing more. Run 157 again to put the value back.
-- Proven by scripts/paper-trade-came-from.sql.

do $$
declare
  rule record;
begin
  perform set_config('lock_timeout', '5s', true);

  for rule in
    select conname
    from pg_constraint
    where conrelid = 'public.paper_trade_ideas'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%came_from%'
  loop
    execute format('alter table public.paper_trade_ideas drop constraint %I', rule.conname);
  end loop;

  update public.paper_trade_ideas set came_from = 'message' where came_from = 'message_link';

  -- 151's list, as it stood before 157.
  alter table public.paper_trade_ideas
    add constraint paper_trade_ideas_came_from_check
    check (came_from in ('stock_page', 'radar', 'small_caps', 'ask', 'message', 'plan', 'own_idea', 'goal_card'));
end $$;
