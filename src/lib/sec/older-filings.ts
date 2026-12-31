/**
 * SEC's older filing lists - pure.
 *
 * A company's filing list holds its newest thousand or so filings. The rest are in further files the list names,
 * each with the days it covers. For a company whose insiders file often, a thousand filings can be under three
 * years, so the report index (./filing-index.ts) would stop short. This says which further files the index needs,
 * and joins them to the list. A file that cannot be read whole is not joined: the index then keeps its shorter reach.
 */
import type { Submissions } from './client';
import { isAccession } from './filing-accession';
import { isFilingDay } from './filing-index';

/** One index needs one or two. More than this is a fault in the list, not a company that files often. */
const MAX_FILES = 4;
const COLUMNS = ['accessionNumber', 'filingDate', 'reportDate', 'acceptanceDateTime', 'form', 'primaryDocument', 'items'] as const;

type Recent = NonNullable<NonNullable<Submissions['filings']>['recent']>;

/** The further files with a filing after `start`, newest first. Empty when none is needed; null when the list does not say plainly. */
export function olderFiles(submissions: Submissions, cik: number, start: string): string[] | null {
  const files = submissions.filings?.files;
  if (!Array.isArray(files)) return null;
  const named: { name: string; to: string }[] = [];
  for (const file of files as { name?: unknown; filingTo?: unknown }[]) {
    // The name goes into a web address: only this company's own file, spelled as SEC spells it.
    if (typeof file?.name !== 'string' || !new RegExp(`^CIK${String(cik).padStart(10, '0')}-submissions-\\d{3}\\.json$`).test(file.name)) return null;
    if (!isFilingDay(file.filingTo)) return null;
    if (file.filingTo > start) named.push({ name: file.name, to: file.filingTo });
  }
  if (named.length > MAX_FILES) return null;
  return named.sort((a, b) => b.to.localeCompare(a.to)).map(({ name }) => name);
}

export const olderFileUrl = (name: string) => `https://data.sec.gov/submissions/${name}`;

/** The list with the further files' filings after its own, or null when a file is not a whole list of filings. */
export function joinOlder(submissions: Submissions, older: readonly unknown[]): Submissions | null {
  const recent = submissions.filings?.recent;
  if (!recent) return null;
  const parts: Recent[] = [recent];
  for (const part of older as (Recent | null)[]) {
    const rows = part?.accessionNumber;
    if (!Array.isArray(rows) || !rows.length || !rows.every((accession) => typeof accession === 'string' && isAccession(accession))) return null;
    if (!(['form', 'filingDate', 'primaryDocument'] as const).every((column) => Array.isArray(part![column]) && part![column]!.length === rows.length)) return null;
    parts.push(part!);
  }
  const joined = Object.fromEntries(COLUMNS.map((column) => [
    column,
    parts.flatMap((part) => (part.accessionNumber ?? []).map((_, i) => part[column]?.[i] ?? '')),
  ])) as Recent;
  return { ...submissions, filings: { ...submissions.filings, recent: joined } };
}
