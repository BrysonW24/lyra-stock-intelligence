-- 178_buy_at_the_open.sql - what a practice buy keeps while it waits for the market to open. Practice money only.
--
-- A practice buy used to be filled at once, at the last price Lyra had read. Nobody could have bought at that price. It
-- now waits as one line of paper_orders and is bought at the opening price of the next trading day.
--
-- The trade does not exist while the buy waits, so what is saved with a trade has to be kept somewhere until then:
--   the price and its day when Buy was pressed, where the idea came from, the reader's stop, target and reason, and
--   Lyra's own reading at that moment (sealed by the server, so a score cannot be written in by hand).
-- If the open costs more than the practice cash, the figures that stopped it are added here.
--
-- One nullable column. Every line there now, and every limit buy and sale, leaves it empty.
-- The table's own rules cover it: the signed-in person reads and writes their own lines and no others, and it goes with
-- the account.
--
-- Safe in either order: until this is applied the app buys at once as it does today, and the app that is live today
-- never names the column.
--
-- Idempotent and additive. No saved row is read, changed or removed.

alter table public.paper_orders add column if not exists placed jsonb;

comment on column public.paper_orders.placed is
  'Only for a practice buy that waits for the open: the price, idea, reason and reading kept from when Buy was pressed, until the trade they belong to is saved. Private to its owner.';
