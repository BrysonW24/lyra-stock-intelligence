/**
 * A yearly or quarterly report set against the company's report of a year before, part by part (table
 * filing_comparisons, migration 173), written nightly by workers/filing_compare/nightly.py with no model.
 *
 * It says which words are new and which were taken out. It never says why, or whether that is good. A part whose
 * heading was not found once in both reports, or that stops at different headings, is "not matched": never new, taken
 * out or the same.
 */
import { READ_MS, accessionsFound, client, withTimeout, type Found } from './filing-summaries';
import { isAccession } from './filing-accession';
import { isFilingDay } from './filing-index';

/** A passage in runs: its words, and whether they are only in this version. */
export type Run = readonly [text: string, differs: boolean];

export interface PassageChange {
  kind: 'changed' | 'added' | 'removed';
  before: Run[] | null;
  after: Run[] | null;
  /** The part the same passage was taken out of, or is now in. */
  moved?: string;
}

export interface Source { filed: string; url: string }

export interface ComparedPart {
  /** SEC's number for it: "1A" in a yearly report, "II-1A" in a quarterly one. */
  id: string;
  /** In plain words: "What could go wrong". */
  name: string;
  /** "Item 1A, risk factors". */
  official: string;
  state: 'changed' | 'same' | 'unmatched';
  /** Why it was not matched. */
  missing?: 'before' | 'after' | 'both' | 'repeated' | 'end';
  before: Source | null;
  after: Source | null;
  /** New words over all words in the newer version, and taken-out words over all words in the older one: 0 to 1. */
  added: number;
  removed: number;
  /** Every change found. `changes` holds the first of them. */
  total: number;
  changes: PassageChange[];
}

export interface FilingComparison {
  accession: string;
  symbol: string;
  form: '10-K' | '10-Q';
  filed: string;
  url: string;
  state: 'compared' | 'withheld' | 'no_earlier' | 'not_loaded';
  /** For `not_loaded`: which of the two. */
  notLoaded?: 'before' | 'after';
  earlier: Source | null;
  /** The newest corrected version, and how many of the parts here are taken from one. */
  corrected?: { filed: string; used: 'all' | 'some' | 'none' };
  parts: ComparedPart[];
  readAt: string;
}

const NAMES: Record<FilingComparison['form'], Record<string, readonly [name: string, official: string]>> = {
  '10-K': {
    '1': ['What it does', 'business'],
    '1A': ['What could go wrong', 'risk factors'],
    '3': ['Legal cases', 'legal proceedings'],
    '7': ['How the year went', 'management’s discussion'],
    '7A': ['Market risks', 'market risk'],
    '9A': ['Checks on its accounts', 'controls'],
  },
  '10-Q': {
    'I-2': ['How the quarter went', 'management’s discussion'],
    'I-3': ['Market risks', 'market risk'],
    'I-4': ['Checks on its accounts', 'controls'],
    'II-1': ['Legal cases', 'legal proceedings'],
    'II-1A': ['What could go wrong', 'risk factors'],
  },
};

type Raw = Record<string, unknown>;
const object = (value: unknown): Raw | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null);
const secUrl = (value: unknown): string | null => (typeof value === 'string' && value.startsWith('https://www.sec.gov/Archives/') ? value : null);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);
const idOf = (part: unknown, item: unknown) => (typeof part === 'string' ? `${part}-${String(item)}` : String(item));

function sourceOf(value: unknown, place?: unknown): Source | null {
  const raw = object(value);
  const url = secUrl(place) ?? secUrl(raw?.url);
  return raw && url && isFilingDay(raw.filed) ? { filed: raw.filed, url } : null;
}

/** The runs, null where there are none, or undefined when they are not what the worker writes. */
function runsOf(value: unknown): Run[] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value) || !value.length) return undefined;
  return value.every((run) => Array.isArray(run) && typeof run[0] === 'string' && typeof run[1] === 'boolean') ? (value as Run[]) : undefined;
}

function changeOf(value: unknown, names: Record<string, readonly [string, string]>): PassageChange | null {
  const raw = object(value);
  const kind = raw?.kind;
  if (kind !== 'changed' && kind !== 'added' && kind !== 'removed') return null;
  const before = runsOf(raw!.before);
  const after = runsOf(raw!.after);
  if (before === undefined || after === undefined || (before === null) !== (kind === 'added') || (after === null) !== (kind === 'removed')) return null;
  const place = raw!.moved_from ?? raw!.moved_to;
  const moved = Array.isArray(place) ? names[idOf(place[0], place[1])]?.[0] : undefined;
  return { kind, before, after, ...(moved ? { moved } : {}) };
}

function partOf(value: unknown, form: FilingComparison['form']): ComparedPart | null {
  const raw = object(value);
  if (!raw) return null;
  const id = idOf(raw.part, raw.item);
  const named = NAMES[form][id];
  if (!named) return null;
  const base = {
    id, name: named[0], official: `Item ${String(raw.item)}, ${named[1]}`,
    before: sourceOf(raw.before_report, raw.before_url), after: sourceOf(raw.after_report, raw.after_url),
    added: 0, removed: 0, total: 0, changes: [],
  };
  if (raw.state === 'unclear') return { ...base, state: 'unmatched', missing: 'repeated' };
  if (raw.state === 'ends_differ') return { ...base, state: 'unmatched', missing: 'end' };
  if (raw.state === 'not_found') {
    const where = Array.isArray(raw.not_found_in) ? raw.not_found_in : [];
    return { ...base, state: 'unmatched', missing: where.length === 1 && (where[0] === 'before' || where[0] === 'after') ? where[0] : 'both' };
  }
  if (!base.before || !base.after) return null;
  if (raw.state === 'same') return raw.changes_total === 0 ? { ...base, state: 'same' } : null;
  const words = object(raw.words);
  const [before, after, removed, added, total] = [words?.before, words?.after, words?.removed, words?.added, raw.changes_total].map(count);
  if (raw.state !== 'changed' || !before || !after || removed == null || added == null || !total || removed > before || added > after) return null;
  const changes = Array.isArray(raw.changes) ? raw.changes.map((change) => changeOf(change, NAMES[form])) : [];
  if (!changes.length || changes.length > total || changes.includes(null)) return null;
  return { ...base, state: 'changed', added: added / after, removed: removed / before, total, changes: changes as PassageChange[] };
}

/** A stored row as the screen may show it, or null when anything in it is not what the worker writes. */
export function comparisonFromRow(row: unknown): FilingComparison | null {
  const raw = object(row);
  if (!raw) return null;
  const { accession, symbol, form, filed, state, read_at: readAt } = raw;
  const url = secUrl(raw.url);
  if (typeof accession !== 'string' || !isAccession(accession) || typeof symbol !== 'string' || !symbol || !url || !isFilingDay(filed)) return null;
  if (typeof readAt !== 'string' || !Number.isFinite(Date.parse(readAt))) return null;
  if ((form !== '10-K' && form !== '10-Q') || (state !== 'compared' && state !== 'withheld' && state !== 'no_earlier' && state !== 'not_loaded')) return null;
  const earlier = sourceOf(raw.earlier);
  if ((earlier === null) !== (state === 'no_earlier')) return null;
  const parts = state === 'compared' && Array.isArray(raw.sections) ? raw.sections.map((section) => partOf(section, form)) : [];
  if ((state === 'compared') !== parts.length > 0 || parts.includes(null)) return null;
  const versions = Array.isArray(raw.corrected) ? raw.corrected.map(object) : [];
  const newest = versions.at(-1)?.filed;
  const held = new Set(versions.flatMap((version) => (Array.isArray(version?.parts) ? version.parts : [])).map((part) => (Array.isArray(part) ? idOf(part[0], part[1]) : '')));
  const taken = parts.filter((part) => part && held.has(part.id)).length;
  return {
    accession, symbol, form, filed, url, state, earlier, readAt, parts: parts as ComparedPart[],
    ...(state === 'not_loaded' ? { notLoaded: raw.reason === 'before' ? ('before' as const) : ('after' as const) } : {}),
    ...(isFilingDay(newest) ? { corrected: { filed: newest, used: taken === 0 ? ('none' as const) : taken === parts.length ? ('all' as const) : ('some' as const) } } : {}),
  };
}

const COLUMNS = 'accession,symbol,form,filed,url,earlier,corrected,state,reason,sections,read_at';
/** The table is not there until migration 173 is applied. That is "no comparison", not a failed read. */
export const NO_TABLE = new Set(['PGRST205', '42P01']);

/** One report's comparison. Null when there is none; 'unread' when the store did not answer or holds one that cannot be shown. */
export async function readFilingComparison(accession: string): Promise<FilingComparison | null | 'unread'> {
  if (!isAccession(accession)) return null;
  const supabase = client();
  if (!supabase) return 'unread';
  try {
    const { data, error } = await withTimeout(supabase.from('filing_comparisons').select(COLUMNS).eq('accession', accession).maybeSingle(), READ_MS);
    if (error) return NO_TABLE.has(error.code) ? null : 'unread';
    return data ? comparisonFromRow(data) ?? 'unread' : null;
  } catch {
    return 'unread';
  }
}

/**
 * Which of these reports were set against an earlier one. A row that says there was nothing to compare, or that a report
 * did not load, is not one: its page would only send the reader on to EDGAR. With no table yet there are none.
 */
export function readComparedAccessions(accessions: string[]): Promise<Found> {
  return accessionsFound(accessions, async (supabase, group) => {
    const { data, error } = await supabase.from('filing_comparisons').select('accession').in('accession', group).eq('state', 'compared');
    return error && NO_TABLE.has(error.code) ? { data: [], error: null } : { data, error };
  });
}
