-- 174_whole_practice_sale.sql
-- Sell everything a pretend holding has, or everything a waiting order was placed on, in one step. Practice money only.
--
-- It was several saves: each purchase, then the holding, then the sale's line, then the orders waiting on it. A break
-- between two of them left the account half sold until the next visit. Here they are all kept, or none is.
-- save_practice_sale (164) sells part of a holding and refuses all of it, so this sits beside it and changes nothing there.
--
-- It runs as the signed-in person, under the tables' own owner-only rules, and only a signed-in account can call it.
-- p_lots is every purchase still open as the app read it, each marked sold or staying. If one has changed, gone or
-- joined them since, nothing is written. A null result on a sold purchase means its splits could not be read, never nought.
--
-- Safe in either order: until this is applied the app saves a whole sale in the older steps, and the app that is live
-- today keeps working with it applied.
--
-- Idempotent: one function. No table, column, policy or saved row is altered by applying it.

create or replace function public.save_practice_close(
  p_account uuid, p_symbol text, p_price numeric, p_quantity numeric, p_lots jsonb,
  p_order uuid default null, p_sold_at timestamptz default null
) returns jsonb language plpgsql security invoker set search_path = pg_catalog,public as $body$
declare
  who uuid := auth.uid();
  at_time timestamptz := clock_timestamp();
  t public.paper_trades%rowtype;
  lot jsonb;
  held numeric;
  total numeric := 0;
  seen integer := 0;
  sold integer := 0;
  balance numeric;
  cost numeric;
begin
  if who is null or not exists(select 1 from public.paper_accounts where id=p_account and user_id=who) then
    raise exception 'wrong account' using errcode='42501';
  end if;
  -- An order says when its price was reached. A sale by hand is now.
  if coalesce(p_price,0)<=0 or coalesce(p_quantity,0)<=0 or greatest(p_price,p_quantity)>='Infinity'::numeric
     or jsonb_typeof(p_lots) is distinct from 'array' or (p_order is null)<>(p_sold_at is null) then
    raise exception 'invalid sale' using errcode='22023';
  end if;
  if p_sold_at is not null then at_time:=p_sold_at; end if;

  select quantity into held from public.paper_positions
    where paper_account_id=p_account and user_id=who and symbol=p_symbol for update;
  if not found then raise exception 'position changed' using errcode='40001'; end if;

  for t in select * from public.paper_trades where user_id=who and paper_account_id=p_account
    and symbol=p_symbol and exit_time is null order by entry_time,id for update
  loop
    seen:=seen+1;
    total:=total+t.quantity;
    select value into lot from jsonb_array_elements(p_lots) where value->>'id'=t.id::text;
    if not found or t.quantity is null or abs(t.quantity-(lot->>'quantity')::numeric)>0.00000001
       or t.fees is distinct from (lot->>'fees')::numeric or t.entry_price is distinct from (lot->>'price')::numeric
       or t.entry_time is distinct from (lot->>'entered')::timestamptz then
      raise exception 'stale lots' using errcode='40001';
    end if;
    if jsonb_typeof(lot->'sold') is distinct from 'boolean' or (p_order is null and not (lot->>'sold')::boolean) then
      raise exception 'invalid selection' using errcode='22023';
    end if;
    if not (lot->>'sold')::boolean then continue; end if;
    sold:=sold+1;
    update public.paper_trades set exit_price=p_price,exit_time=at_time,realised_pnl=(lot->>'pnl')::numeric,
      exit_reason=case when p_order is null then 'manual_close' else 'order:'||p_order::text end
      where id=t.id and user_id=who and exit_time is null;
    if not found then raise exception 'sale refused' using errcode='40001'; end if;
  end loop;
  if sold=0 or seen<>jsonb_array_length(p_lots) or abs(total-held)>0.00000001 then
    raise exception 'sale no longer agrees' using errcode='40001';
  end if;

  select sum(quantity),sum(entry_price*quantity) into balance,cost from public.paper_trades
    where paper_account_id=p_account and user_id=who and symbol=p_symbol and exit_time is null;
  if coalesce(balance,0)>0 then
    update public.paper_positions set quantity=balance,average_price=round(cost/balance,4),updated_at=clock_timestamp()
      where paper_account_id=p_account and user_id=who and symbol=p_symbol;
  else
    delete from public.paper_positions where paper_account_id=p_account and user_id=who and symbol=p_symbol;
  end if;
  if not found then raise exception 'position absent' using errcode='40001'; end if;

  if p_order is null then
    insert into public.paper_orders(user_id,paper_account_id,symbol,side,order_type,quantity,status,reason_code,filled_at)
      values(who,p_account,p_symbol,'sell','market',p_quantity,'filled','manual_close',at_time);
    -- Nothing is left for a waiting order to sell.
    update public.paper_orders set status='cancelled',updated_at=clock_timestamp() where user_id=who and paper_account_id=p_account
      and symbol=p_symbol and side='sell' and status='open' and filled_at is null;
  else
    update public.paper_orders set status='filled',filled_at=at_time,updated_at=clock_timestamp()
      where id=p_order and user_id=who and paper_account_id=p_account and symbol=p_symbol and side='sell' and status='open';
    if not found then raise exception 'order changed' using errcode='40001'; end if;
  end if;
  return jsonb_build_object('saved',true,'sold',sold);
end $body$;
revoke all on function public.save_practice_close(uuid,text,numeric,numeric,jsonb,uuid,timestamptz) from public,anon;
grant execute on function public.save_practice_close(uuid,text,numeric,numeric,jsonb,uuid,timestamptz) to authenticated;
