-- 183_fund_holders.sql
-- What every large US manager did in each scanned company in a quarter, counted from SEC's quarterly Form 13F files.
--
-- One row a company a quarter:
--   symbol          the company's ticker
--   period_end      the quarter end the holdings are as of
--   compared_with   the quarter end before it
--   holders         managers that reported owning shares at period_end
--   compared        managers that reported both quarters whole and owned shares in either. The five counts below add up to it
--   bought_new, added, unchanged, cut, sold_out   one count a manager; "unchanged" is a share count within 5%
--   usual_change    the middle holder's shares now over its shares before. Far from 1 is probably a share split, and then
--                   no change can be read from the counts
--   public_on       the last day of SEC's file the quarter was read from, so a past ranking never uses it early
--   source_file     that file's name
--   read_at         when the job read it
--
-- Counts only: no manager is named and nothing is about a reader. No policy: the server reads and writes it with the
-- service role. A quarter can be counted again when SEC puts out a fuller file. The job cannot delete a row.
-- Size: about 200 bytes a row with its key, so under 0.1 MB a year for 98 companies. Kept.
-- NOTHING WRITES OR READS THIS YET. Idempotent + additive: no existing table or row is changed.
create table if not exists public.fund_holders (
  symbol        text not null check (char_length(symbol) between 1 and 12),
  period_end    date not null,
  compared_with date not null,
  holders       integer not null check (holders >= 0),
  compared      integer not null check (compared >= 0),
  bought_new    integer not null check (bought_new >= 0),
  added         integer not null check (added >= 0),
  unchanged     integer not null check (unchanged >= 0),
  cut           integer not null check (cut >= 0),
  sold_out      integer not null check (sold_out >= 0),
  usual_change  numeric check (usual_change > 0),
  public_on     date not null,
  source_file   text not null check (char_length(source_file) between 1 and 120),
  read_at       timestamptz not null default now(),
  primary key (symbol, period_end),
  constraint fund_holders_counts_add_up check (bought_new + added + unchanged + cut + sold_out = compared),
  constraint fund_holders_is_a_quarter_end check (
    period_end = (date_trunc('quarter', period_end::timestamp) + interval '3 months' - interval '1 day')::date
    and compared_with = (date_trunc('quarter', period_end::timestamp) - interval '1 day')::date),
  constraint fund_holders_public_after_quarter check (public_on > period_end)
);

alter table public.fund_holders enable row level security;
revoke all on public.fund_holders from public, anon, authenticated, service_role;
grant select, insert, update on public.fund_holders to service_role;
