import type { Submissions } from './client';

/** SEC accession numbers: pure, safe for the browser (no database client here). */
const ACCESSION = /^\d{10}-\d{2}-\d{6}$/;

/** "0000320193-26-000105" from an EDGAR archive URL (.../data/320193/000032019326000105/doc.htm), or null. */
export function accessionFromUrl(url: string): string | null {
  const match = /\/Archives\/edgar\/data\/\d+\/(\d{18})\//.exec(url);
  if (!match) return null;
  const raw = match[1]!;
  return `${raw.slice(0, 10)}-${raw.slice(10, 12)}-${raw.slice(12)}`;
}

export function isAccession(value: string): boolean {
  return ACCESSION.test(value);
}

/** Compare the entire submissions list before a reader applies its own date and form filters. */
export function reconcileAccessions(submissions: Submissions) {
  const recent = submissions.filings?.recent;
  const first = new Map<string, number>();
  const disputed = new Set<string>();
  recent?.accessionNumber?.forEach((accession, index) => {
    const prior = first.get(accession);
    if (prior === undefined) first.set(accession, index);
    else if ([recent.form, recent.filingDate, recent.primaryDocument, recent.reportDate, recent.acceptanceDateTime, recent.items]
      .some((column) => column?.[prior] !== column?.[index])) disputed.add(accession);
  });
  return { first, disputed };
}

/** How far back the nightly job summarises (workers/filing_summaries/filing_summary.py LOOKBACK_DAYS). */
export const SUMMARY_WINDOW_DAYS = 7;

export type SummaryState = 'ready' | 'pending' | 'never';

/**
 * What an opened filing row says about its summary: `ready` when one is stored, `pending` while the
 * filing is still inside the nightly window (it may get one tonight, or none if it cannot be checked),
 * `never` once it is older than the window - the job does not go back.
 */
export function summaryState(accession: string | null, filed: string, summarised: ReadonlySet<string>, nowMs: number): SummaryState {
  if (accession && summarised.has(accession)) return 'ready';
  const cutoff = new Date(nowMs - SUMMARY_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  return filed >= cutoff ? 'pending' : 'never';
}
