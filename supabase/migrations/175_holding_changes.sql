-- 175_holding_changes.sql - every purchase an account saves, and every change made to one afterwards.
--
-- APPLIED BY HAND, and nowhere yet. The app does not wait for it: until it is applied nothing is kept here, and the
-- download of an account leaves the table out.
--
-- Why: portfolio_positions holds only what a holding is NOW. A correction, a sale or an undo writes over the shares,
-- the cost or the day in place, and what was there before is gone.
--
-- One row each time a holding is added, changed, closed, opened again or removed. `before` and `after` hold the seven
-- things that say what was bought: ticker, shares, cost, fee, day, currency, and whether it is still held. A change to
-- anything else (a note, a stop, a target) is not a change to the purchase, and saving the same figures again is not a
-- change at all, so neither writes a row.
--
-- The database writes the row, in the same save as the holding. So every way in is covered (the form, an import, a
-- correction, Ask, an undo), and a save that is refused leaves no row. If the row cannot be written, neither is the
-- holding.
--
-- A holding saved before this was applied has no row until it next changes. That row's `before` is what it was, so
-- nothing is lost from then on. What was written over earlier cannot be brought back. No saved row is read, copied or
-- altered by applying this.
--
-- ADD ONLY. Nobody can change a row, and one goes only with its account: the triggers below refuse everyone else, the
-- server included. A signed-in account can read its own rows and can write none.
--
-- Small: about 400 bytes a change. It adds one table, two functions and three triggers, one of them on
-- portfolio_positions. Idempotent. To stop it: drop trigger keep_holding_change on public.portfolio_positions; the
-- rows stay.

create table if not exists public.holding_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- The holding's own id. Not a link: this row outlives a holding that is removed.
  position_id uuid not null,
  symbol text not null,
  what text not null check (what in ('added', 'changed', 'closed', 'reopened', 'removed')),
  before jsonb,
  after jsonb,
  -- When the row was written, so two changes in one save keep their order.
  changed_at timestamptz not null default clock_timestamp(),
  check ((what = 'added') = (before is null)),
  check ((what = 'removed') = (after is null))
);

comment on table public.holding_changes is
  'Every purchase an account saved and every change to one, before and after. Written by the database as the holding is saved. The owner reads their own; nobody changes a row, and one goes only with its account.';

create index if not exists idx_holding_changes_position on public.holding_changes (user_id, position_id, id);

alter table public.holding_changes enable row level security;

drop policy if exists holding_changes_owner_sel on public.holding_changes;
create policy holding_changes_owner_sel on public.holding_changes for select using (auth.uid() = user_id);

revoke all on public.holding_changes from public, anon, authenticated, service_role;
grant select on public.holding_changes to authenticated, service_role;

-- Runs with the table owner's rights, because the account saving the holding has none to write here. It takes the
-- account from the holding itself, whose own rules already decided who may save it.
create or replace function public.keep_holding_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  was jsonb;
  is_now jsonb;
  was_held boolean := false;
  held boolean := false;
  lot public.portfolio_positions%rowtype;
  kind text;
begin
  if tg_op <> 'INSERT' then
    lot := old;
    was_held := old.is_active is true;
    was := jsonb_build_object('symbol', old.symbol, 'quantity', old.quantity, 'average_buy_price', old.average_buy_price,
      'brokerage_fee', old.brokerage_fee, 'purchase_date', old.purchase_date, 'currency', old.currency, 'is_active', old.is_active);
  end if;
  if tg_op <> 'DELETE' then
    lot := new;
    held := new.is_active is true;
    is_now := jsonb_build_object('symbol', new.symbol, 'quantity', new.quantity, 'average_buy_price', new.average_buy_price,
      'brokerage_fee', new.brokerage_fee, 'purchase_date', new.purchase_date, 'currency', new.currency, 'is_active', new.is_active);
  end if;

  -- The one-person rows from before accounts have no owner to show a history to.
  if lot.user_id is null or was = is_now then
    return null;
  end if;
  -- The whole account is being deleted, and its history goes too.
  if tg_op = 'DELETE' and not exists (select 1 from public.profiles where id = lot.user_id) then
    return null;
  end if;

  kind := case
    when tg_op = 'INSERT' then 'added'
    when tg_op = 'DELETE' then 'removed'
    when was_held and not held then 'closed'
    when held and not was_held then 'reopened'
    else 'changed'
  end;
  insert into public.holding_changes (user_id, position_id, symbol, what, before, after)
  values (lot.user_id, lot.id, lot.symbol, kind, was, is_now);
  return null;
end;
$$;

create or replace function public.holding_changes_keep()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.profiles where id = old.user_id) then
      return old;
    end if;
  end if;
  raise exception 'holding_changes is add only: a saved change is never altered, and goes only with its account';
end;
$$;

revoke execute on function public.keep_holding_change() from public, anon, authenticated, service_role;
revoke execute on function public.holding_changes_keep() from public, anon, authenticated, service_role;

drop trigger if exists holding_changes_keep on public.holding_changes;
create trigger holding_changes_keep
  before update or delete on public.holding_changes
  for each row execute function public.holding_changes_keep();

drop trigger if exists holding_changes_keep_all on public.holding_changes;
create trigger holding_changes_keep_all
  before truncate on public.holding_changes
  for each statement execute function public.holding_changes_keep();

drop trigger if exists keep_holding_change on public.portfolio_positions;
create trigger keep_holding_change
  after insert or update or delete on public.portfolio_positions
  for each row execute function public.keep_holding_change();
