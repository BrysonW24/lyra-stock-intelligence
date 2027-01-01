-- 172_paper_trade_reasons.sql - the reader's reason for a pretend buy, and their review of it.
--
-- APPLIED BY HAND, and nowhere yet. Until it is, the buy sheet does not offer the questions, and no page shows
-- a reason or a review: the app asks whether the tables are there and leaves the row out when they are not.
--
-- Two tables, each with one row a trade at most:
--   paper_trade_reasons  why this one, what would prove it wrong, and when to look again. Written at the buy.
--   paper_trade_reviews  what the reader would change, and a note. Written once there is a result.
--
-- They are apart from paper_trade_ideas (134) on purpose. The buy is saved by save_paper_fill, which this file does
-- not touch, so a reason that cannot be saved never costs the reader their trade.
--
-- KEPT AS WRITTEN. A signed-in account can add its own row and delete it, and can never change one. The two times
-- are the database's own: an account has no right to write them. A reason can be added only within a day of the
-- buy, so it is always from before the result.
--
-- Private: read for the signed-in person only, never part of a shared result, and nothing here is sent anywhere.
-- Both rows go with the trade and with the account. No message is sent on the day to look again.
-- Small: two rows of about 300 bytes a pretend buy. Idempotent + additive. Run 134 before it.

create table if not exists public.paper_trade_reasons (
  paper_trade_id uuid primary key references public.paper_trades(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  why text check (char_length(btrim(why)) between 1 and 300),
  -- 'stop': it closes under the stop kept with the trade. 'fund': it trails the index fund. 'own': the reader's own
  -- words, which Lyra never checks. The stop's price is not repeated here: it is paper_trade_ideas.stop_price.
  wrong_if text check (wrong_if in ('stop', 'fund', 'own')),
  wrong_words text check (char_length(btrim(wrong_words)) between 1 and 300),
  -- The days Lyra already checks. Empty: the reader picked none.
  look_again_days smallint check (look_again_days in (5, 20, 60)),
  written_at timestamptz not null default now(),
  -- Their own words are there exactly when they chose to write them.
  check ((wrong_if is not distinct from 'own') = (wrong_words is not null)),
  -- A row that answers nothing is not a reason.
  check (why is not null or wrong_if is not null or look_again_days is not null)
);

create table if not exists public.paper_trade_reviews (
  paper_trade_id uuid primary key references public.paper_trades(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  would_change text not null check (would_change in ('nothing', 'too_soon', 'hurry', 'crowd', 'luck')),
  note text check (char_length(btrim(note)) between 1 and 300),
  reviewed_at timestamptz not null default now()
);

comment on table public.paper_trade_reasons is
  'Why a pretend buy was made, what would prove it wrong and when to look again, in the reader''s own words. Owner adds, reads and deletes; nobody changes a row. Never sent and never shared.';
comment on table public.paper_trade_reviews is
  'What the reader would change about a finished pretend trade, with a note. Owner adds, reads and deletes; nobody changes a row. Never sent and never shared.';

create index if not exists idx_paper_trade_reasons_user on public.paper_trade_reasons (user_id);
create index if not exists idx_paper_trade_reviews_user on public.paper_trade_reviews (user_id);

alter table public.paper_trade_reasons enable row level security;
alter table public.paper_trade_reviews enable row level security;

drop policy if exists paper_trade_reasons_owner_sel on public.paper_trade_reasons;
create policy paper_trade_reasons_owner_sel on public.paper_trade_reasons for select using (auth.uid() = user_id);
drop policy if exists paper_trade_reasons_owner_del on public.paper_trade_reasons;
create policy paper_trade_reasons_owner_del on public.paper_trade_reasons for delete using (auth.uid() = user_id);
drop policy if exists paper_trade_reasons_owner_ins on public.paper_trade_reasons;
create policy paper_trade_reasons_owner_ins on public.paper_trade_reasons
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.paper_trades t
      where t.id = paper_trade_id and t.user_id = auth.uid() and t.created_at > now() - interval '1 day'
    )
  );

drop policy if exists paper_trade_reviews_owner_sel on public.paper_trade_reviews;
create policy paper_trade_reviews_owner_sel on public.paper_trade_reviews for select using (auth.uid() = user_id);
drop policy if exists paper_trade_reviews_owner_del on public.paper_trade_reviews;
create policy paper_trade_reviews_owner_del on public.paper_trade_reviews for delete using (auth.uid() = user_id);
drop policy if exists paper_trade_reviews_owner_ins on public.paper_trade_reviews;
create policy paper_trade_reviews_owner_ins on public.paper_trade_reviews
  for insert with check (
    auth.uid() = user_id
    and exists (select 1 from public.paper_trades t where t.id = paper_trade_id and t.user_id = auth.uid())
  );

-- No update for a signed-in account, and an insert may name only the reader's own columns.
revoke all on public.paper_trade_reasons, public.paper_trade_reviews from public, anon, authenticated;
grant select, delete on public.paper_trade_reasons, public.paper_trade_reviews to authenticated;
grant insert (paper_trade_id, user_id, why, wrong_if, wrong_words, look_again_days) on public.paper_trade_reasons to authenticated;
grant insert (paper_trade_id, user_id, would_change, note) on public.paper_trade_reviews to authenticated;
grant all on public.paper_trade_reasons, public.paper_trade_reviews to service_role;
