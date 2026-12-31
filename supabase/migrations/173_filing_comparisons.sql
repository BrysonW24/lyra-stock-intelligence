-- 173_filing_comparisons.sql
-- Each new annual or quarterly report from a company Lyra scans, set against its report of a year before, part by
-- part: which parts have new words, and the passages that differ (workers/filing_compare/nightly.py). No model.
-- One row per report, keyed by its EDGAR accession number.
--
-- What a row holds: public SEC text only, the same for every reader. Nothing personal.
-- Size: at most 30 changes a part and 1,500 letters a passage, about 80 KB a row. About 250 reports a year for
-- 62 companies, so about 20 MB a year.
--
-- Readers: a filing's page (anon and signed-in, read only). Writer: the worker, with the service role, which bypasses
-- row level security, so no write policy is created. The worker writes a row again when a corrected report arrives.
-- Nothing is deleted here. Idempotent + additive. Until it is applied the worker exits with a notice and the page
-- shows no comparison.

create table if not exists public.filing_comparisons (
  accession text primary key,
  symbol text not null,
  form text not null check (form in ('10-K', '10-Q')),
  period date not null,
  filed date not null,
  url text not null,
  -- The accession numbers of the corrections to it and to the earlier report when they were compared: a new one means compare again.
  corrected_by jsonb not null default '[]'::jsonb,
  -- [{accession, form, period, filed, url, parts}]: the corrected versions, and the parts taken from each.
  corrected jsonb not null default '[]'::jsonb,
  -- {accession, period, filed, url} of the report it is set against. Null when there is none.
  earlier jsonb,
  state text not null check (state in ('compared', 'withheld', 'no_earlier', 'not_loaded')),
  reason text,
  -- Each part, as nightly.py's `kept` writes it. Empty unless the two were compared.
  sections jsonb not null,
  method text not null,
  -- when SEC was read, and when the row was written.
  read_at timestamptz not null,
  written_at timestamptz not null default now(),
  constraint filing_comparisons_sections check (jsonb_typeof(sections) = 'array' and (state = 'compared') = (jsonb_array_length(sections) > 0))
);

create index if not exists idx_filing_comparisons_filed on public.filing_comparisons (filed desc);

alter table public.filing_comparisons enable row level security;
revoke all on public.filing_comparisons from public, anon, authenticated;
grant select on public.filing_comparisons to anon, authenticated;
drop policy if exists filing_comparisons_read on public.filing_comparisons;
create policy filing_comparisons_read on public.filing_comparisons for select to anon, authenticated using (true);
