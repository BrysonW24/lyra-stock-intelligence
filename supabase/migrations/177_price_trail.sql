-- 177_price_trail.sql
-- What happened to a price after it was first saved. The scan writes over a saved hour when the source sends it again,
-- so a corrected price used to replace the first one without a trace, and a set of prices that was refused was dropped.
--
-- price_corrections   one row a save that changed a company's saved prices. Written by a trigger inside the database, so
--                     the scan reads nothing back and no other writer can skip it
--   bars              how many saved hours changed, with the first and the last of them
--   lowest, highest   the new close over the old one, at its least and its most. Both 0.5 over every hour is a two for
--                     one split put through the past. 1 is a close that stayed while another price in the hour moved
--   changed           the five hours that moved most: the time, then open, high, low and close before, then after
-- price_refusals      the first set refused for a company on a UTC day, of each kind, with its newest prices
--   kind              impossible: a price that cannot be right. jump: it does not follow on from the price held
--
-- A price given for an hour that had none is not a correction. Volume is left out: it is revised after most hours. So is
-- a change under one part in 100,000, which is how a source rounds.
--
-- If the trail cannot be written the price is still saved: a record of a scan must never stop one.
--
-- Prices are not shown to anybody from here, so no reader has access: the service role only, and it can only add.
-- Size: scripts/price-trail.sql measures a month on every run.
-- Idempotent + additive: no existing row is changed. Lyra works the same until it is applied.
create table if not exists public.price_corrections (
  id        bigint generated always as identity primary key,
  symbol    text not null,
  timeframe text not null,
  found_at  timestamptz not null default now(),
  bars      integer not null check (bars > 0),
  first_bar timestamptz not null,
  last_bar  timestamptz not null,
  lowest    numeric,
  highest   numeric,
  changed   jsonb not null check (jsonb_typeof(changed) = 'array' and jsonb_array_length(changed) between 1 and 5)
);
create index if not exists idx_price_corrections_symbol on public.price_corrections (symbol, found_at desc);

create table if not exists public.price_refusals (
  symbol     text not null check (char_length(symbol) between 1 and 20),
  timeframe  text not null,
  day        date not null,
  kind       text not null check (kind in ('impossible', 'jump')),
  reason     text not null check (char_length(reason) between 1 and 500),
  refused_at timestamptz not null default now(),
  bars       jsonb not null check (jsonb_typeof(bars) = 'array' and jsonb_array_length(bars) between 1 and 24),
  primary key (symbol, timeframe, day, kind)
);

alter table public.price_corrections enable row level security;
alter table public.price_refusals enable row level security;
revoke all on public.price_corrections, public.price_refusals from public, anon, authenticated, service_role;
grant select, insert on public.price_corrections, public.price_refusals to service_role;
-- No policies, and no right to change or delete: what was first saved stays as it was.

create or replace function public.price_moved(was numeric, is_now numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select was is not null and (is_now is null or abs(is_now - was) > abs(was) * 0.00001);
$$;
revoke execute on function public.price_moved(numeric, numeric) from public, anon, authenticated;
grant execute on function public.price_moved(numeric, numeric) to service_role;

create or replace function public.keep_price_corrections()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.price_corrections (symbol, timeframe, bars, first_bar, last_bar, lowest, highest, changed)
  select symbol, timeframe, count(*), min(candle_time), max(candle_time), round(min(ratio), 6), round(max(ratio), 6),
         jsonb_agg(jsonb_build_array(candle_time, was, is_now) order by place) filter (where place <= 5)
  from (
    select o.symbol, o.timeframe, o.candle_time,
           n.close / nullif(o.close, 0) as ratio,
           jsonb_build_array(o.open, o.high, o.low, o.close) as was,
           jsonb_build_array(n.open, n.high, n.low, n.close) as is_now,
           row_number() over (
             partition by o.symbol, o.timeframe
             order by greatest(
               abs(n.open / nullif(o.open, 0) - 1), abs(n.high / nullif(o.high, 0) - 1),
               abs(n.low / nullif(o.low, 0) - 1), abs(n.close / nullif(o.close, 0) - 1)
             ) desc nulls first, o.candle_time desc
           ) as place
    from saved_before o
    join saved_after n on n.id = o.id
    where public.price_moved(o.open, n.open) or public.price_moved(o.high, n.high)
       or public.price_moved(o.low, n.low) or public.price_moved(o.close, n.close)
  ) moved
  group by symbol, timeframe;
  return null;
exception when others then
  raise warning 'price_corrections: a change was not kept (%)', sqlstate;
  return null;
end;
$$;
revoke execute on function public.keep_price_corrections() from public, anon, authenticated;

drop trigger if exists keep_price_corrections on public.stock_candles;
create trigger keep_price_corrections
  after update on public.stock_candles
  referencing old table as saved_before new table as saved_after
  for each statement execute function public.keep_price_corrections();
