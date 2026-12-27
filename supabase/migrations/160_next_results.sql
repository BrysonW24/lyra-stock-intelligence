-- 160_next_results.sql
-- The day each US company on Lyra's list next reports, one row a company, written over each night by
-- workers/dividends/next_results.py from Yahoo Finance, which its prices and dividends come from.
--
-- Why a table of its own: company_events holds Finnhub's calendar. Its job deletes earnings rows it did not write,
-- and the messages readers receive are written from it.
--
-- The day is New York's. `results_date` is empty when the source names no day ahead, so an old one never stays up.
-- Until this is applied the job records nothing and the stock page leaves the row out.
--
-- Size: about 200 bytes a row, so about 20 KB for 100 companies.
-- Public market data, the same for every reader, so anyone may read it; only the service role writes.
-- Idempotent + additive.
create table if not exists public.next_results (
  symbol       text primary key,
  results_date date,
  -- True unless the source plainly says the day is not its own estimate.
  is_estimate  boolean not null default true,
  source_name  text not null,
  source_url   text not null,
  read_at      timestamptz not null default now()
);

alter table public.next_results enable row level security;
revoke all on public.next_results from public, anon, authenticated;
grant select on public.next_results to anon, authenticated;
drop policy if exists next_results_read on public.next_results;
create policy next_results_read on public.next_results for select to anon, authenticated using (true);
-- No write policies and no write grants: the service role only.
