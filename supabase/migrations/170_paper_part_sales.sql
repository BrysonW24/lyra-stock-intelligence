-- 170_paper_part_sales.sql
-- When part of one pretend buy is sold, the shares sold become a closed trade of their own (save_practice_sale,
-- migration 164) and the idea stays with the shares still held. So the sold part had nothing to say which idea it
-- came from, and no index price to be set against. One row here joins the two and keeps the index fund's price at
-- the sale. The idea's own index_exit_price is for the sale of what is left, so it cannot hold this one.
--
-- The server writes every row: the index price is Lyra's reading, and a signed-in account can only read and delete
-- its own. A null price means it could not be read, never nought. Nothing is made up for a part sold before this.
--
-- Both ids point at paper_trades, and not at paper_trade_ideas, so the one link from an idea to its trade that the
-- app reads stays the only one.
--
-- Small: one row of about 150 bytes a part sale. It goes with either trade and with the account.
-- Idempotent + additive. It needs paper_trades only. Safe to leave unapplied: the app then shows no part sales.

create table if not exists public.paper_part_sales (
  -- The closed trade that holds the shares sold.
  paper_trade_id uuid primary key,
  -- The trade it was split from, which keeps the idea.
  idea_trade_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  index_exit_price numeric check (index_exit_price > 0),
  created_at timestamptz not null default now(),
  constraint paper_part_sales_sold_fkey foreign key (paper_trade_id) references public.paper_trades(id) on delete cascade,
  constraint paper_part_sales_idea_fkey foreign key (idea_trade_id) references public.paper_trades(id) on delete cascade
);

comment on table public.paper_part_sales is
  'Which pretend buy a part sale came from, and the index fund''s price at that sale. Owner reads and deletes; only the server writes.';

create index if not exists idx_paper_part_sales_idea
  on public.paper_part_sales (user_id, idea_trade_id);

alter table public.paper_part_sales enable row level security;

drop policy if exists paper_part_sales_owner_sel on public.paper_part_sales;
create policy paper_part_sales_owner_sel on public.paper_part_sales
  for select using (auth.uid() = user_id);

drop policy if exists paper_part_sales_owner_del on public.paper_part_sales;
create policy paper_part_sales_owner_del on public.paper_part_sales
  for delete using (auth.uid() = user_id);

revoke all on public.paper_part_sales from public, anon, authenticated;
grant select, delete on public.paper_part_sales to authenticated;
grant all on public.paper_part_sales to service_role;
