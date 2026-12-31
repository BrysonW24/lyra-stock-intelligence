-- 169_price_history.sql
-- Daily closes kept for good, so the company ranking can be tested over 20, 126 and 756 trading days. The hourly prices
-- in stock_candles go at 380 days, which is too short for the longest of the three.
--
-- price_closes    one row a company a trading day, and the two index funds the test compares with (QQQ and STW.AX)
--   close         the price as it TRADED that day, in the listing's own currency. It is never restated for a later split,
--                 so old rows stay true. To compare two days, divide the earlier close by every split dated after it, up
--                 to and including the later day
--   state         closed: there is a close. not-traded: the source has the day and nobody traded. missing: the exchange
--                 was open, and five trading days later the source had still given nothing for this company. A gap is
--                 filled if the source gives the close later, however old it is
-- share_events    splits (new shares for each old one) and dividends (cash a share as paid, before any later split), by
--                 the day they took effect
-- price_read_to   for each exchange, the last day by which every followed company has a row. A test period that runs past
--                 it is not finished
--
-- What a share was finally worth when a company is bought or fails, and the day, is checked by hand against the company's
-- own notice, so it is kept in contracts/ended-listings.json with its source and not here.
--
-- A close can be corrected for ten days. After that it stands: the database refuses a change. A gap can be filled at any
-- time. Written by workers/price_history, which does nothing until these tables exist.
--
-- Prices are not shown to anybody from here, so no reader has access: the service role only.
-- Size: scripts/price-history.sql measures a month at 101 and at 602 names on every run.
-- Idempotent + additive: no existing table or row is changed.
create table if not exists public.price_closes (
  symbol  text not null check (symbol = upper(symbol) and char_length(symbol) between 1 and 20),
  day     date not null,
  close   numeric check (close > 0),
  state   text not null check (state in ('closed', 'not-traded', 'missing')),
  read_at timestamptz not null default now(),
  primary key (symbol, day),
  constraint price_closes_close_or_reason check ((state = 'closed') = (close is not null))
);
create index if not exists idx_price_closes_day on public.price_closes (day);

create table if not exists public.share_events (
  symbol  text not null check (symbol = upper(symbol) and char_length(symbol) between 1 and 20),
  day     date not null,
  kind    text not null check (kind in ('split', 'dividend')),
  value   numeric not null check (value > 0),
  read_at timestamptz not null default now(),
  primary key (symbol, day, kind)
);

create table if not exists public.price_read_to (
  exchange text primary key check (exchange in ('US', 'ASX')),
  day      date not null,
  read_at  timestamptz not null default now()
);

alter table public.price_closes enable row level security;
alter table public.share_events enable row level security;
alter table public.price_read_to enable row level security;
revoke all on public.price_closes, public.share_events, public.price_read_to from public, anon, authenticated, service_role;
grant select, insert, update on public.price_closes, public.share_events, public.price_read_to to service_role;
-- No policies, and no right to delete: a day that is kept stays kept.

create or replace function public.price_closes_stand()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'utc')::date;
begin
  -- Sydney can be a day ahead.
  if new.day > today + 1 then
    raise exception 'price_closes: % has a price for %, which has not happened', new.symbol, new.day;
  end if;
  if tg_op = 'UPDATE' then
    if (new.symbol, new.day) is distinct from (old.symbol, old.day) then
      raise exception 'price_closes: a row stays with its company and day';
    end if;
    if old.state = 'closed' and (new.state <> 'closed' or (new.close <> old.close and today > old.day + 10)) then
      raise exception 'price_closes: the close of % on % stands', old.symbol, old.day;
    end if;
  end if;
  new.read_at := now();
  return new;
end;
$$;
revoke execute on function public.price_closes_stand() from public, anon, authenticated;

drop trigger if exists price_closes_stand on public.price_closes;
create trigger price_closes_stand
  before insert or update on public.price_closes
  for each row execute function public.price_closes_stand();
