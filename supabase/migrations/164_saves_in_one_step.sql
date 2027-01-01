-- 164_saves_in_one_step.sql
-- Four saves that each commit whole or not at all, called by the import, sold shares and practice pages.
--
-- 1. add_holdings_if_absent (from 098): a new holding now saves its currency from its market. Before this it took
--    the column's default, US dollars, so a new ASX holding was saved in the wrong currency. It also refuses an
--    undated lot beside another lot of the same name, because that can be one purchase listed twice.
-- 2. replace_imported_holding: correct one name from a statement. An ASX lot saved before this migration is marked with
--    the old default, US dollars, or with nothing. Neither says what it was bought in, so neither stops the correction.
--    Its mark is left as it is: only a new lot is given one.
-- 3. save_imported_sales: save a statement's sales, and set aside the ones they replace.
-- 4. save_practice_sale: sell part of a pretend holding, oldest purchase first. Practice money only.
--
-- Every function runs as the signed-in person, under the tables' own owner-only rules, and only a signed-in account
-- can call one. Each takes a snapshot of what the page was shown and refuses if it has changed since.
--
-- Apply this BEFORE the app that calls it. Without it a correction, an import of sales or a part sale is not saved,
-- and the page says so. The app that is live today keeps working with it applied.
--
-- Idempotent: functions only. No table, column, policy or saved row is altered by applying it.

create or replace function public.add_holdings_if_absent(p_holdings jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_added text[];
  v_held text[];
  v_inserted integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_holdings is null or pg_catalog.jsonb_typeof(p_holdings) <> 'array' then
    raise exception 'holdings must be an array' using errcode = '22023';
  end if;

  -- One save at a time for this account. Held until the transaction (this call) ends.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('lyra.add_holdings_if_absent:' || v_user::text, 0)
  );

  -- Empty text is read as no value before any cast, so a blank price is "no cost" and never a cast error.
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_holdings) as t(item)
    where nullif(pg_catalog.btrim(t.item ->> 'symbol'), '') is null
       or coalesce(nullif(pg_catalog.btrim(t.item ->> 'quantity'), '')::numeric, 0) <= 0
       or nullif(pg_catalog.btrim(t.item ->> 'average_buy_price'), '')::numeric <= 0
  ) then
    raise exception 'every holding needs a symbol, a quantity above zero, and a price above zero or no price' using errcode = '22023';
  end if;

  -- A broker export can list an undated snapshot beside a dated trade of the same purchase. Nothing ties the two
  -- together, so a new name with both is refused, not counted twice. A name already held is left alone as before.
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_holdings) as t(item)
    where not exists (
      select 1 from public.portfolio_positions p
      where p.user_id = v_user and p.is_active and p.symbol = pg_catalog.upper(pg_catalog.btrim(t.item ->> 'symbol'))
    )
    group by pg_catalog.upper(pg_catalog.btrim(t.item ->> 'symbol'))
    having pg_catalog.count(*) > 1 and pg_catalog.bool_or(nullif(pg_catalog.btrim(t.item ->> 'purchase_date'), '') is null)
  ) then
    raise exception 'Check the purchase dates before saving more than one lot of the same holding.' using errcode = 'P0001';
  end if;

  with typed as (
    select
      pg_catalog.upper(pg_catalog.btrim(t.item ->> 'symbol')) as symbol,
      nullif(pg_catalog.btrim(t.item ->> 'quantity'), '')::numeric as quantity,
      nullif(pg_catalog.btrim(t.item ->> 'average_buy_price'), '')::numeric as average_buy_price,
      greatest(coalesce(nullif(pg_catalog.btrim(t.item ->> 'brokerage_fee'), '')::numeric, 0), 0) as brokerage_fee,
      nullif(pg_catalog.btrim(t.item ->> 'purchase_date'), '')::date as purchase_date,
      nullif(t.item ->> 'notes', '') as notes,
      t.ord
    from pg_catalog.jsonb_array_elements(p_holdings) with ordinality as t(item, ord)
  ),
  held as (
    select distinct typed.symbol
    from typed
    where exists (
      select 1
      from public.portfolio_positions p
      where p.user_id = v_user and p.symbol = typed.symbol and p.is_active
    )
  ),
  put as (
    insert into public.portfolio_positions (user_id, symbol, quantity, average_buy_price, brokerage_fee, purchase_date, notes, is_active, currency)
    select v_user, typed.symbol, typed.quantity, typed.average_buy_price, typed.brokerage_fee, typed.purchase_date, typed.notes, true,
      case when pg_catalog.right(typed.symbol, 3) = '.AX' then 'AUD' when typed.symbol ~ '^[A-Z][A-Z0-9-]*$' then 'USD' else null end
    from typed
    where typed.symbol not in (select held.symbol from held)
    order by typed.ord
    returning symbol
  )
  select
    coalesce((select pg_catalog.array_agg(distinct put.symbol order by put.symbol) from put), '{}'::text[]),
    coalesce((select pg_catalog.array_agg(held.symbol order by held.symbol) from held), '{}'::text[]),
    (select pg_catalog.count(*)::integer from put)
  into v_added, v_held, v_inserted;

  return pg_catalog.jsonb_build_object('added', pg_catalog.to_jsonb(v_added), 'already_held', pg_catalog.to_jsonb(v_held), 'inserted', v_inserted);
end;
$$;


revoke all on function public.add_holdings_if_absent(jsonb) from public, anon;
grant execute on function public.add_holdings_if_absent(jsonb) to authenticated;

-- Swap one name's lots for the ones in a statement, in one transaction. p_seen is what the reader's page was shown:
-- if any lot has changed since, nothing is written. A lot that leaves is switched off, never deleted.
create or replace function public.replace_imported_holding(p_symbol text,p_seen jsonb,p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
 u uuid := auth.uid();
 incoming public.portfolio_positions%rowtype;
 stored public.portfolio_positions%rowtype;
 written integer := 0;
 ids uuid[] := '{}';
 unit text := case when right(p_symbol,3)='.AX' then 'AUD' when p_symbol ~ '^[A-Z][A-Z0-9-]*$' then 'USD' else null end;
 -- What a saved lot may be marked with. Any other currency on it was put there by someone, and is refused.
 marks text[] := case when unit='AUD' then array['AUD','USD',''] else array[unit] end;
begin
 if u is null or unit is null or jsonb_typeof(p_seen) is distinct from 'array' or
    jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)=0 then
   raise exception 'Unverified input' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lyra.add_holdings_if_absent:'||u::text,0));
 -- Check the lot values read by this request before making any changes.
 for stored in select * from public.portfolio_positions where user_id=u and symbol=p_symbol order by id for update loop
   ids:=array_append(ids,stored.id);
   if not exists (
     select 1 from jsonb_populate_recordset(null::public.portfolio_positions,p_seen) s
     where (s.id,s.quantity,s.average_buy_price,s.brokerage_fee,s.purchase_date,s.is_active,s.currency,
            s.target_allocation_pct,s.stop_loss_price,s.take_profit_price,s.notes)
        is not distinct from
           (stored.id,stored.quantity,stored.average_buy_price,stored.brokerage_fee,stored.purchase_date,stored.is_active,stored.currency,
            stored.target_allocation_pct,stored.stop_loss_price,stored.take_profit_price,stored.notes)
   ) then raise exception 'Portfolio changed' using errcode='40001'; end if;
   if stored.is_active and coalesce(stored.currency,'')<>all(marks) then
      raise exception 'Check original currency' using errcode='22023';
   end if;
 end loop;
 if cardinality(ids)<>jsonb_array_length(p_seen) then raise exception 'Portfolio changed' using errcode='40001'; end if;
 if jsonb_array_length(p_rows)>1 and exists(select from jsonb_array_elements(p_rows) r where nullif(r->>'purchase_date','') is null)
    then raise exception 'Check purchase dates' using errcode='22023'; end if;
 if exists(select 1 from jsonb_populate_recordset(null::public.portfolio_positions,p_rows) r
           where r.id is not null group by r.id having count(*)>1) then raise exception 'Repeated lot'; end if;
 update public.portfolio_positions p set is_active=false
 where user_id=u and symbol=p_symbol and is_active
 and not exists (select from jsonb_populate_recordset(null::public.portfolio_positions,p_rows) r where r.id=p.id);
 for incoming in select * from jsonb_populate_recordset(null::public.portfolio_positions,p_rows) loop
   if coalesce(incoming.quantity,0)<=0 or incoming.average_buy_price<0 or coalesce(incoming.brokerage_fee,0)<0 then
     raise exception 'Check quantity, cost and fees' using errcode='22023';
   end if;
   if incoming.id is null then
     insert into public.portfolio_positions(user_id,symbol,currency,quantity,average_buy_price,brokerage_fee,purchase_date,is_active,
                 target_allocation_pct,stop_loss_price,take_profit_price,notes)
     values (u,p_symbol,unit,incoming.quantity,incoming.average_buy_price,incoming.brokerage_fee,incoming.purchase_date,true,
             incoming.target_allocation_pct,incoming.stop_loss_price,incoming.take_profit_price,incoming.notes);
   else
     update public.portfolio_positions p set quantity=incoming.quantity, brokerage_fee=incoming.brokerage_fee,is_active=true,
       target_allocation_pct=coalesce(incoming.target_allocation_pct,p.target_allocation_pct),
       stop_loss_price=coalesce(incoming.stop_loss_price,p.stop_loss_price),
       take_profit_price=coalesce(incoming.take_profit_price,p.take_profit_price),notes=coalesce(incoming.notes,p.notes)
     where user_id=u and symbol=p_symbol and p.id=incoming.id and p.id=any(ids) and coalesce(p.currency,'')=any(marks)
     and p.purchase_date is not distinct from incoming.purchase_date and p.average_buy_price is not distinct from incoming.average_buy_price;
     if not found then raise exception 'Lot identity changed' using errcode='40001'; end if;
   end if;
   written:=written+1;
 end loop;
 return written;
end; $$;
revoke all on function public.replace_imported_holding(text,jsonb,jsonb) from public,anon;
grant execute on function public.replace_imported_holding(text,jsonb,jsonb) to authenticated;

-- A competing sale or a changed undo list invalidates the plan. Never commit half a purchase match.
create or replace function public.save_imported_sales(p_seen uuid[],p_undo uuid[],p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
 u uuid := auth.uid();
 actual uuid[];
 changed integer;
begin
 if u is null or p_seen is null or p_undo is null or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_array_length(p_rows)=0 then raise exception 'Unverified input' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lyra.add_holdings_if_absent:'||u::text,0));
 actual:=array(select id from public.sold_lots where user_id=u and undone_at is null order by id for update);
 if actual is distinct from array(select unnest(p_seen) order by 1) then raise exception 'Sales changed' using errcode='40001'; end if;
 update public.sold_lots set undone_at=now() where user_id=u and id=any(p_undo) and undone_at is null and source='import';
 get diagnostics changed=row_count;
 if changed<>cardinality(p_undo) then raise exception 'Sales changed' using errcode='40001'; end if;
 insert into public.sold_lots(user_id,symbol,currency,quantity,bought_on,cost,sold_on,proceeds,source,trade_number,fingerprint,piece)
 select u,r.symbol,r.currency,r.quantity,r.bought_on,r.cost,r.sold_on,r.proceeds,'import',r.trade_number,r.fingerprint,r.piece
 from jsonb_populate_recordset(null::public.sold_lots,p_rows) r;
 get diagnostics changed=row_count;
 return changed;
end; $$;
revoke all on function public.save_imported_sales(uuid[],uuid[],jsonb) from public,anon;
grant execute on function public.save_imported_sales(uuid[],uuid[],jsonb) to authenticated;

-- A part sale can span two purchases and leave some of the second. The order, the closed pieces, what is left and the
-- position are one transaction. The profit is worked out again here: the figure sent is only ever compared.
create or replace function public.save_practice_sale(
  p_account uuid, p_symbol text, p_request uuid, p_price numeric,
  p_quantity numeric, p_fee numeric, p_expected numeric, p_original jsonb, p_pieces jsonb
) returns jsonb language plpgsql security invoker set search_path = pg_catalog,public as $body$
declare
  who uuid := auth.uid();
  at_time timestamptz := clock_timestamp();
  t public.paper_trades%rowtype;
  before_row jsonb;
  part jsonb;
  shares_before numeric;
  raw_total numeric := 0;
  adjusted_total numeric := 0;
  factor numeric;
  sold_raw numeric;
  sold_now numeric;
  buy_fee numeric;
  fee_sum numeric := 0;
  taken numeric := 0;
  account_currency text;
  share_currency text;
  conversion numeric;
  realised numeric;
  charged numeric;
  cumulative_net numeric := 0;
  net_cents numeric := 0;
  seen integer := 0;
  used integer := 0;
  balance numeric;
  cost numeric;
begin
  if who is null or not exists(select 1 from public.paper_accounts where id=p_account and user_id=who) then
    raise exception 'wrong account' using errcode='42501';
  end if;
  if p_request is null or coalesce(p_price,0)<=0 or coalesce(p_fee,-1)<0 or coalesce(p_quantity,0)<=0
     or p_quantity>=coalesce(p_expected,0) or p_quantity<>round(p_quantity,6)
     or greatest(p_price,p_fee,p_expected,p_quantity)>='Infinity'::numeric
     or jsonb_typeof(p_original) is distinct from 'array' or jsonb_typeof(p_pieces) is distinct from 'array' then
    raise exception 'invalid selection' using errcode='22023';
  end if;
  select currency into account_currency from public.paper_accounts where id=p_account and user_id=who;
  share_currency:=case when upper(p_symbol) like '%.AX' then 'AUD' when strpos(p_symbol,'.')=0 then 'USD' end;
  if share_currency is null or account_currency is null or account_currency !~ '^[A-Z]{3}$'
    or p_fee<>round(greatest(3,round(p_price*p_quantity,2)*0.001),2) then
    raise exception 'unknown market or invalid commission' using errcode='22023';
  end if;
  select quantity into shares_before from public.paper_positions
    where paper_account_id=p_account and user_id=who and symbol=p_symbol for update;
  if not found or shares_before<=0 then raise exception 'position changed' using errcode='40001'; end if;
  -- Uniqueness of the request on the order protects against replay even if a later buy restores the quantity.
  insert into public.paper_orders(id,user_id,paper_account_id,symbol,side,order_type,quantity,status,reason_code,filled_at)
    values(p_request,who,p_account,p_symbol,'sell','market',p_quantity,'filled','manual_close',at_time);
  for t in select * from public.paper_trades where user_id=who and paper_account_id=p_account
    and symbol=p_symbol and exit_time is null order by entry_time,id for update
  loop
    seen:=seen+1;
    select value into before_row from jsonb_array_elements(p_original) where value->>'id'=t.id::text;
    factor:=(before_row->>'factor')::numeric;
    if not found or t.entry_time is null or t.entry_time>at_time or t.quantity<=0 or t.entry_price<=0 or t.fees is null
       or t.quantity is distinct from (before_row->>'quantity')::numeric or t.fees is distinct from (before_row->>'fees')::numeric
       or t.entry_price is distinct from (before_row->>'price')::numeric or t.entry_time is distinct from (before_row->>'entered')::timestamptz
       or coalesce(factor,0)<=0 or factor>='Infinity'::numeric then
      raise exception 'stale lots' using errcode='40001';
    end if;
    raw_total:=raw_total+t.quantity;
    adjusted_total:=adjusted_total+t.quantity*factor;
    if taken>=p_quantity then continue; end if;
    part:=p_pieces->used;
    used:=used+1;
    sold_now:=least(p_quantity-taken,t.quantity*factor);
    sold_raw:=(part->>'sold_original')::numeric;
    buy_fee:=(part->>'purchase_fee')::numeric;
    if part->>'id' is distinct from t.id::text or sold_raw is null or sold_raw<=0 or sold_raw>t.quantity
       or abs(sold_raw*factor-sold_now)>0.00000001 or abs(coalesce((part->>'sold')::numeric,0)-sold_now)>0.00000001
       or (sold_now=t.quantity*factor and sold_raw<>t.quantity)
       or (sold_now<t.quantity*factor and sold_raw=t.quantity)
       or buy_fee is null or buy_fee<0 or buy_fee>t.fees or buy_fee<>round(t.fees*sold_raw/t.quantity,2)
       or (sold_raw=t.quantity and buy_fee<>t.fees) or coalesce((part->>'sale_fee')::numeric,-1)<0
       or part->>'pnl' is null or abs((part->>'pnl')::numeric)>='Infinity'::numeric then
      raise exception 'invalid FIFO allocation' using errcode='22023';
    end if;
    -- Recompute net proceeds from the locked purchases. A submitted profit is never authoritative.
    charged:=round(p_fee*(taken+sold_now)/p_quantity,2)-fee_sum;
    conversion:=case when jsonb_typeof(t.risk_snapshot->'currency_cost')='number' and account_currency<>share_currency
      then round(p_price*sold_now*0.005,2) else 0 end;
    cumulative_net:=cumulative_net+p_price*sold_now-t.entry_price*sold_raw-buy_fee-charged-conversion;
    realised:=round(cumulative_net,2)-net_cents;
    net_cents:=net_cents+realised;
    if charged is distinct from (part->>'sale_fee')::numeric or realised is distinct from (part->>'pnl')::numeric then
      raise exception 'inconsistent fees or result' using errcode='22023';
    end if;
    taken:=taken+sold_now;
    fee_sum:=fee_sum+(part->>'sale_fee')::numeric;
    if sold_raw=t.quantity then
      update public.paper_trades set exit_price=p_price,exit_time=at_time,realised_pnl=realised,
        exit_reason='manual_close' where id=t.id and user_id=who and exit_time is null;
    else
      -- The original id, its buy key and its idea stay with the remainder.
      update public.paper_trades set quantity=t.quantity-sold_raw,fees=t.fees-buy_fee
        where id=t.id and user_id=who and exit_time is null;
      if not found then raise exception 'lot unavailable' using errcode='40001'; end if;
      insert into public.paper_trades(user_id,paper_account_id,symbol,strategy_id,entry_time,entry_price,quantity,fees,
        slippage,signal_snapshot,risk_snapshot,thesis_snapshot,exit_time,exit_price,realised_pnl,exit_reason)
        values(who,p_account,p_symbol,t.strategy_id,t.entry_time,t.entry_price,sold_raw,buy_fee,t.slippage,t.signal_snapshot,
          t.risk_snapshot,t.thesis_snapshot,at_time,p_price,realised,'manual_close');
    end if;
    if not found then raise exception 'sale refused' using errcode='40001'; end if;
  end loop;
  if seen<>jsonb_array_length(p_original) or used<>jsonb_array_length(p_pieces) or abs(raw_total-shares_before)>0.00000001
     or abs(adjusted_total-p_expected)>0.00000001 or taken<>p_quantity or fee_sum<>p_fee then
    raise exception 'sale no longer agrees' using errcode='40001';
  end if;
  select sum(quantity),sum(entry_price*quantity) into balance,cost from public.paper_trades
    where paper_account_id=p_account and user_id=who and symbol=p_symbol and exit_time is null;
  if coalesce(balance,0)<=0 then raise exception 'no remainder' using errcode='40001'; end if;
  update public.paper_positions set quantity=balance,average_price=round(cost/balance,4),updated_at=at_time
    where paper_account_id=p_account and user_id=who and symbol=p_symbol;
  if not found then raise exception 'position absent' using errcode='40001'; end if;
  update public.paper_orders set status='cancelled',updated_at=at_time where user_id=who and paper_account_id=p_account
    and symbol=p_symbol and side='sell' and status='open' and filled_at is null;
  return jsonb_build_object('saved',true,'quantity',taken,'request',p_request);
end $body$;
revoke all on function public.save_practice_sale(uuid,text,uuid,numeric,numeric,numeric,numeric,jsonb,jsonb) from public,anon;
grant execute on function public.save_practice_sale(uuid,text,uuid,numeric,numeric,numeric,numeric,jsonb,jsonb) to authenticated;
