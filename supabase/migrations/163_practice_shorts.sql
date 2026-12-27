-- 163_practice_shorts.sql
-- Pretend shorts in the practice account: which way each trade goes.
--
-- A short is one row of paper_trades with side 'short': entry_ is the sale and exit_ is the buying back. It is never a
-- line of paper_positions, which holds only shares that are held, so code from before this never takes one for a holding.
-- What is set aside is half the sale, so it is worked out and not saved.
--
-- Every row there now is a buy, which is what the default says of it. The app reads trades without this column until it
-- is applied (src/lib/trading/trade-sides.ts) and offers no short.
--
-- The unique rule is on open shorts only: one of a share at a time in each account, whatever two requests at once do.
-- Row security is unchanged: 020 made this table its owner's alone, and 032 took away the read that let others in.
-- Size: a few bytes a row. Pretend money only: nothing here can reach a broker.
-- Idempotent + additive.
alter table public.paper_trades add column if not exists side text not null default 'long';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'paper_trades_side_check' and conrelid = 'public.paper_trades'::regclass
  ) then
    alter table public.paper_trades add constraint paper_trades_side_check check (side in ('long', 'short'));
  end if;
end $$;

comment on column public.paper_trades.side is
  'long: shares bought and held. short: borrowed shares sold first, where entry_ is the sale and exit_ the buying back.';

create unique index if not exists uq_paper_trades_open_short
  on public.paper_trades (paper_account_id, symbol) where side = 'short' and exit_time is null;
