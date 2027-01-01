-- 180_price_trail_repeats.sql
-- The price trail (177) keeps each price an hour has held once. A source can answer with one price, then another, then the
-- first again, scan after scan, and 177 kept every turn: in its first six hours 193 changes, for 57 different hours.
--
-- An hour that goes to a price the trail already has for it, before or after, is no longer kept again. The prices are all
-- still there. What is lost is how often it turned: the hour's price now is in stock_candles, not in the newest row here.
-- bars, first_bar, last_bar, lowest, highest and changed are about the hours kept by that save.
-- Only the five hours that moved most are written out (177), so a turn of any other hour can still be kept again.
--
-- Idempotent. One function is replaced; no table, right, trigger or saved row is touched. If this fails, the price is
-- still saved, as in 177.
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
    where (public.price_moved(o.open, n.open) or public.price_moved(o.high, n.high)
        or public.price_moved(o.low, n.low) or public.price_moved(o.close, n.close))
      and not exists (
        select 1
        from public.price_corrections c, jsonb_array_elements(c.changed) kept
        where c.symbol = o.symbol and c.timeframe = o.timeframe
          and o.candle_time between c.first_bar and c.last_bar
          and (kept ->> 0)::timestamptz = o.candle_time
          and jsonb_build_array(n.open, n.high, n.low, n.close) in (kept -> 1, kept -> 2)
      )
  ) moved
  group by symbol, timeframe;
  return null;
exception when others then
  raise warning 'price_corrections: a change was not kept (%)', sqlstate;
  return null;
end;
$$;
revoke execute on function public.keep_price_corrections() from public, anon, authenticated;
