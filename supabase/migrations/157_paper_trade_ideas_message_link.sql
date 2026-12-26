-- 157_paper_trade_ideas_message_link.sql
-- One more place a pretend trade can start from: a link in a message.
--
-- A pretend trade keeps where the reader started it (paper_trade_ideas.came_from, migration 134), and the table
-- allows only the places it lists. A button in a message can now open Test an idea on one share, and this lets a try
-- from there be told from one made on that page without a message. It adds the one value 'message_link' to the list.
--
-- THE TWO NAMES, because they mislead on their own:
--   'message'      means the Test an idea page, opened with no share named. No message was tapped. It got its name
--                  because the page shows the idea the evening message offers. Track Record says "Test an idea".
--   'message_link' means a link in a message, which opened that page on one share. Track Record says "a message".
-- The new value is for the link, not the page, so that every row saved before this keeps a true name.
--
-- Additive + idempotent: no row is altered, dropped or rewritten, no column, policy or function is touched. The
-- rule is taken off and put back with one more value inside one statement (the block below), which Postgres runs
-- as a whole or not at all under any runner, so there is no moment without a rule.
-- Every value allowed before is still allowed, so every existing row passes the new rule. Run twice, it leaves
-- the same one rule. It needs migration 134 (the table); without it this stops with an error and changes nothing.
-- SAFE WHILE THE APP IS LIVE: it needs the table to itself for a moment and waits 5 seconds at most for it. Past that
-- it stops with nothing changed, and can be run again.
-- APPLY ORDER: after 151, and BEFORE the code that saves 'message_link' goes live. Applied early it changes nothing.
-- If that code went live first, a try from a message's link would be refused until this is applied.
-- NOT APPLIED here: Lyra-comms applies it, after the founder's yes.
-- Proven by scripts/paper-trade-came-from.sql, run by migrate-from-zero.sh.
--
-- To reverse: scripts/undo-157-message-link.sql. Rows already saved as 'message_link' are kept, and become 'message'.

do $$
declare
  rule record;
begin
  perform set_config('lock_timeout', '5s', true);

  -- Found by what it checks, not by a guessed name, as in 151.
  for rule in
    select conname
    from pg_constraint
    where conrelid = 'public.paper_trade_ideas'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%came_from%'
  loop
    execute format('alter table public.paper_trade_ideas drop constraint %I', rule.conname);
  end loop;

  alter table public.paper_trade_ideas
    add constraint paper_trade_ideas_came_from_check
    check (came_from in ('stock_page', 'radar', 'small_caps', 'ask', 'message', 'plan', 'own_idea', 'goal_card', 'message_link'));
end $$;
