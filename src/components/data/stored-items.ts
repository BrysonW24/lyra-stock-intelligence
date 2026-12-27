/** Each stored row as Stored data shows it: what it is about, the words under its name, and the figure its bar draws. */
import { noYear, localDayIso, DEFAULT_DAY_ZONE, withWeekday } from '@/lib/local-day';
import { subjectParts, type IndexNames } from '@/lib/stored-subject';
import type { StoredRow, StoredTableData, StoredTableSpec } from '@/lib/stored-tables';
import { clockIn, zonePlace } from '@/lib/timezone';

/** Company by ticker, from the scan list. */
export type Names = Record<string, { company?: string; industry?: string }>;

export interface StoredItem {
  /** Its place in the address, the same after a reload. */
  id: string;
  spec: StoredTableSpec;
  row: StoredRow;
  /** Its calendar day, or '' where none is stored. */
  day: string;
  /** The ticker, for a row about one company. */
  ticker: string;
  name: string;
  company?: string;
  /** What the company does, from the scan list. Said when the row is opened. */
  industry?: string;
  /** Under the name in the list. */
  second: string;
  /** What the row says when it is opened: "AVGO fell 5.4%". */
  headline: string;
  /** Beside its day on the price chart ("Down 5.4%"). Left out for a row that is not something that happened. */
  mark?: string;
  /** What its bar measures, and which way. Null for a row with no figure of its own. */
  bar: { size: number; tone: 'positive' | 'negative' | 'quiet' | 'own'; of: BarOf } | null;
  /** For a fall from a high, which high: "Below 20-session high". */
  measured?: string;
  /** A date still to come: stored, but not something that has happened. */
  coming: boolean;
}

type BarOf = 'move' | 'high' | 'size' | 'ratio';

const round = (n: number) => Number(n.toFixed(2));
/** "7.2%": no sign, as the words beside it say which way. Under 0.05 it keeps two places, so a small move is not 0.0%. */
const percent = (n: number) => `${Math.abs(n) < 0.05 && n !== 0 ? round(Math.abs(n)) : Number(Math.abs(n).toFixed(1))}%`;
const text = (value: unknown) => (value == null || value === '' ? '' : Array.isArray(value) ? value.join(', ') : String(value));
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const numberOf = (value: unknown) => (typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN);

/** "23 Dec, 8:41am Sydney time". The zone is given, so the server and the browser print the same words. */
export function momentWords(iso: string, zone?: string | null): string {
  if (Number.isNaN(Date.parse(iso))) return iso;
  const at = new Date(iso);
  return `${noYear(localDayIso(at, zone))}, ${clockIn(at, zone ?? DEFAULT_DAY_ZONE)} ${zonePlace(zone ?? DEFAULT_DAY_ZONE)} time`;
}

/** A calendar day. Dates stored as days stay as they are; a stored time is placed on the reader's own day. */
function dayOf(spec: StoredTableSpec, row: StoredRow, zone?: string | null): string {
  const raw = spec.table === 'market_events' ? row.session_date : spec.table === 'event_risks' ? row.risk_date : row[spec.readAt];
  if (typeof raw !== 'string' || !raw) return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : Number.isNaN(Date.parse(raw)) ? raw.slice(0, 10) : localDayIso(new Date(raw), zone);
}

const NOTICE = 'ex-dividend:';

function eventItem(spec: StoredTableSpec, row: StoredRow, indexes: IndexNames): Omit<StoredItem, 'id' | 'spec' | 'row' | 'day' | 'company' | 'industry'> {
  const subject = typeof row.subject === 'string' ? row.subject : '';
  const notice = subject.startsWith(NOTICE) ? subject.slice(NOTICE.length) : '';
  const part = notice ? { name: notice, kind: '', region: '' } : subjectParts(row.subject, row.region, indexes);
  const about = { name: part.name, ticker: part.kind ? '' : part.name, coming: row.kind === 'scheduled' };
  if (about.coming) {
    const words = [notice ? 'Ex-dividend' : part.kind, row.company_check === 'unread' && 'Company not checked'].filter(Boolean).join(' · ');
    return { ...about, second: words || 'Coming date', headline: notice ? `${notice} ex-dividend` : part.name, bar: null };
  }
  // An index names its market. A theme names its own only when it is not the United States, the one market they come from today.
  const kind = [part.kind, part.kind && (part.kind === 'Index' || part.region !== 'United States') ? part.region : ''].filter(Boolean).join(' · ');
  const said = (words: string) => (kind ? `${kind} · ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words);
  // To two places, as the opened row says it, so a move too small to print is "Unchanged" and never "Fell 0%".
  const move = round(numberOf(row.move_pct)) + 0;
  // Nothing stored is not 0, so a row with no move says that and draws no bar.
  if (!Number.isFinite(move)) return { ...about, second: said('No move stored'), headline: part.name, bar: null };
  const measured = spec.columns.find((c) => c.key === 'kind')?.words?.[String(row.kind)] ?? '';
  // A fall from a high is not a day's move, so the row says which it is.
  if (row.kind === 'drawdown') {
    const words = `${percent(move)} ${measured.charAt(0).toLowerCase()}${measured.slice(1)}`;
    return { ...about, second: said(words), headline: `${part.name} ${words}`, mark: words, measured: measured || undefined, bar: { size: Math.abs(move), tone: 'negative', of: 'high' } };
  }
  const way = move > 0 ? 'Rose' : move < 0 ? 'Fell' : 'Unchanged';
  const words = move === 0 ? way : `${way} ${percent(move)}`;
  return {
    ...about, second: said(words), headline: `${part.name} ${words.charAt(0).toLowerCase()}${words.slice(1)}`,
    mark: move === 0 ? way : `${move > 0 ? 'Up' : 'Down'} ${percent(move)}`,
    bar: { size: Math.abs(move), tone: move < 0 ? 'negative' : move > 0 ? 'positive' : 'quiet', of: 'move' },
  };
}

function figureItem(spec: StoredTableSpec, row: StoredRow): Omit<StoredItem, 'id' | 'spec' | 'row' | 'day' | 'company' | 'industry'> {
  const ticker = text(row.symbol);
  const about = { name: ticker || '-', ticker, coming: false };
  if (spec.table === 'event_risks') {
    const words = row.event_risk ? `${capital(text(row.event_risk))} event risk` : 'No risk stored';
    return { ...about, second: words, headline: `${about.name} ${words.toLowerCase()}`, mark: row.event_risk ? words : undefined, bar: null };
  }
  if (spec.table === 'fundamental_snapshots') {
    const cap = numberOf(row.market_cap);
    const words = Number.isFinite(cap) ? `US$${round(cap).toLocaleString('en-US')} bn market cap` : 'No market cap shown';
    return { ...about, second: words, headline: `${about.name} fundamentals`, bar: cap > 0 ? { size: cap, tone: 'own', of: 'size' } : null };
  }
  const ratio = numberOf(row.pe_ratio);
  const words = [Number.isFinite(ratio) ? `P/E ${round(ratio)}` : 'No P/E stored', text(row.valuation_flag)].filter(Boolean).join(' · ');
  return { ...about, second: words, headline: `${about.name} valuation`, bar: ratio > 0 ? { size: ratio, tone: 'own', of: 'ratio' } : null };
}

/** A table's rows, newest day first. Rows keep their order within a day. */
export function storedItems({ spec, rows }: StoredTableData, zone: string | null | undefined, names: Names, indexes: IndexNames): StoredItem[] {
  return rows
    .map((row): StoredItem => {
      const own = spec.table === 'market_events' ? eventItem(spec, row, indexes) : figureItem(spec, row);
      const day = dayOf(spec, row, zone);
      const about = text(spec.table === 'market_events' ? row.subject : row.symbol);
      const company = own.ticker ? names[own.ticker]?.company ?? (text(row.company_name) || undefined) : undefined;
      return { ...own, id: [spec.table, about, text(row.kind), day].filter(Boolean).join('~'), spec, row, day, company, industry: own.ticker ? names[own.ticker]?.industry : undefined };
    })
    .sort((a, b) => b.day.localeCompare(a.day));
}

/** The newest day something was stored for. A coming date is stored under its future day, so it is never the newest. */
export const newestDay = (items: StoredItem[]): string => items.find(({ coming, day }) => !coming && day)?.day ?? '';

const BARS: Record<BarOf, string> = { move: 'Bars show the move that day', high: 'Bars show how far below the high', size: 'Bars show market cap', ratio: 'Bars show P/E' };

/** One card of rows: its title, what its bars measure, and the largest of them, which its longest bar stands for. */
export interface StoredCard { title: string; bars?: string; largest: number; items: StoredItem[] }

const card = (title: string, items: StoredItem[]): StoredCard => {
  const measured = items.find(({ bar }) => bar)?.bar;
  return { title, bars: measured ? BARS[measured.of] : undefined, largest: Math.max(0, ...items.map(({ bar }) => bar?.size ?? 0)), items };
};

/**
 * A table's rows as cards: each day under its own title, newest first. A fall from a high is measured over weeks and a
 * move over one day, so the two never share a card, where the longer bar would read as the worse day. Dates still to
 * come are a card of their own, soonest first.
 */
export function storedCards(items: StoredItem[], title: string): { days: StoredCard[][]; coming?: StoredCard } {
  const happened = items.filter(({ coming }) => !coming);
  const coming = items.filter((item) => item.coming).reverse();
  const days = [...new Set(happened.map(({ day }) => day))].map((day) => {
    const rows = happened.filter((item) => item.day === day);
    const on = day ? withWeekday(day) : 'no day stored';
    const falls = rows.filter(({ bar }) => bar?.of === 'high');
    const rest = rows.filter((item) => !falls.includes(item));
    return [...(rest.length ? [card(`${title}, ${on}`, rest)] : []), ...(falls.length ? [card(`${falls[0]!.measured ?? 'Below a recent high'}, ${on}`, falls)] : [])];
  });
  return { days, coming: coming.length ? card(`${title}, coming dates`, coming) : undefined };
}

const NUMBERS = new Set(['move_pct', 'market_cap', 'revenue_growth_yoy', 'gross_margin', 'pe_ratio', 'price_to_sales', 'rule_of_40']);
/** Said by the opened row's own head, so not again under it. */
const IN_THE_HEAD = new Set(['symbol', 'company_name', 'session_date', 'risk_date']);
const DIRECTION: Record<string, string> = { up: 'Up', down: 'Down', flat: 'Flat', rise: 'Up', fall: 'Down' };

/** Every stored column of a row in words: codes said, numbers to two places. The table first, then when it was written and read. */
export function storedFacts({ spec, row, industry }: StoredItem, zone: string | null | undefined, indexes: IndexNames): { name: string; second: string }[] {
  const said = (key: string, value: unknown, words?: Record<string, string>): string => {
    if (words?.[String(value)]) return words[String(value)]!;
    if (key === 'subject') return subjectParts(value, row.region, indexes).name.replace(/^ex-dividend:/, '');
    // The same region the row's own line gives: an index reads its market ("Taiwan"), never the session it is filed under.
    if (key === 'region') return subjectParts(row.subject, value, indexes).region;
    if (key === 'direction' && typeof value === 'string') return DIRECTION[value.toLowerCase()] ?? capital(value).replace(/[_-]+/g, ' ');
    if (NUMBERS.has(key) && typeof value === 'number') return String(round(value) + 0);
    return text(value);
  };
  const written = row[spec.readAt];
  const when = (value: unknown) => (typeof value !== 'string' || !value ? '' : /^\d{4}-\d{2}-\d{2}$/.test(value) ? noYear(value) : momentWords(value, zone));
  return [
    { name: 'Table', second: spec.title },
    ...(industry ? [{ name: 'Industry', second: industry }] : []),
    ...spec.columns.filter(({ key }) => !IN_THE_HEAD.has(key)).map(({ key, label, words }) => ({ name: label, second: said(key, row[key], words) || '-' })),
    ...(when(written) ? [{ name: spec.writtenWord, second: when(written) }] : []),
    ...(when(row.read_at) ? [{ name: 'Read', second: when(row.read_at) }] : []),
    ...(spec.table === 'event_risks' && Array.isArray(row.source_event_ids) && row.source_event_ids.length ? [{ name: 'Events', second: row.source_event_ids.join(', ') }] : []),
  ];
}
