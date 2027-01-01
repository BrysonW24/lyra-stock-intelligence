-- 161_holding_check_ins.sql
-- How confident a person said they were in one holding on one day, from 1 (very low) to 5 (very high), and why in
-- a line of their own. Portfolio shows each one later beside what the price did next.
-- It is their answer and never a default: with no row nothing is drawn, and no level is guessed from anything else.
--
-- One row a holding a day, about 120 bytes. Answering again on the same day changes that day's row. Kept until they
-- delete the account. Owner-only RLS on read and write. No job reads this table and nothing is sent from it. The
-- reason is never sent to an AI model: evidence on it is looked up in the reader's own browser.
--
-- Until this is applied the app says a check-in cannot be kept yet and still shows the evidence, so the order of
-- applying this and deploying the code does not matter.
--
-- Idempotent + additive: no existing table, column or row is altered, dropped or rewritten. The only
-- policies touched are this table's own, dropped and made again so a second run changes nothing.

create table if not exists public.holding_check_ins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null check (char_length(symbol) between 1 and 15),
  day date not null,
  level smallint not null check (level between 1 and 5),
  reason text not null default '' check (char_length(reason) <= 120),
  updated_at timestamptz not null default now(),
  primary key (user_id, symbol, day)
);

comment on table public.holding_check_ins is
  'How confident a person said they were in a holding on a day, 1 to 5, and why in a line. One row a holding a day, owner-only. Read and written by /api/account/check-ins.';
comment on column public.holding_check_ins.day is
  'The day in Sydney the answer was given, set by the server.';

alter table public.holding_check_ins enable row level security;

drop policy if exists holding_check_ins_owner_sel on public.holding_check_ins;
create policy holding_check_ins_owner_sel on public.holding_check_ins
  for select using (auth.uid() = user_id);

drop policy if exists holding_check_ins_owner_ins on public.holding_check_ins;
create policy holding_check_ins_owner_ins on public.holding_check_ins
  for insert with check (auth.uid() = user_id);

drop policy if exists holding_check_ins_owner_upd on public.holding_check_ins;
create policy holding_check_ins_owner_upd on public.holding_check_ins
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists holding_check_ins_owner_del on public.holding_check_ins;
create policy holding_check_ins_owner_del on public.holding_check_ins
  for delete using (auth.uid() = user_id);
