/** The four kinds explore-filings-v3.html splits the filings into. Pure, safe for the browser. */
export type FilingKind = 'results' | 'quarterly' | 'annual' | 'other';

/** One kind a filing. A current report is Results only when it reports results of operations (item 2.02); a 20-F is a foreign company's annual report. */
export function filingKind(form: string, covers: string): FilingKind {
  if (form === '10-K' || form === '20-F') return 'annual';
  if (form === '10-Q') return 'quarterly';
  return form === '8-K' && /results of operations/i.test(covers) ? 'results' : 'other';
}
