/**
 * How widely the other scanned companies' prices spread, and which of them are left out and why
 * (mockups/free-cash-and-price-spread-v3.html). The measure, the middle and "dearer" or "cheaper" are `priceContext`'s, so the
 * card and the words in More about can never disagree. Pure: every row arrives read.
 */
import { priceContext, priceMeasure, times, usable, type PriceContext, type PriceRow } from '@/lib/price-context';

/** Why a company is not compared. `differ`: two figures were stored on its newest day and they disagree, so neither is used. */
export type LeftOutWhy = 'loss' | 'none' | 'old' | 'differ';
/** What was found for a name with no usable row this week. A name that is in neither has nothing stored at all. */
export type Away = Readonly<Record<string, 'old' | 'differ'>>;

export interface PriceSpread {
  measure: PriceContext['measure'];
  value: number;
  /** The compared companies' figures, smallest first. */
  others: number[];
  leftOut: Record<LeftOutWhy, number>;
  /** Null under `MIN_OTHERS`: no middle is named. */
  context: PriceContext | null;
  /** The middle half of the others. Null with no middle. */
  half: { from: number; to: number } | null;
  asOf?: string;
  source?: string;
}

/** The value a share of the way along a sorted list, read between its two nearest. */
function along(sorted: readonly number[], share: number): number {
  const at = (sorted.length - 1) * share;
  const low = sorted[Math.floor(at)]!;
  const high = sorted[Math.ceil(at)]!;
  return low + (high - low) * (at - Math.floor(at));
}

/** Null when the company itself has no figure to compare. `names` is every company that could be compared, this one included. */
export function priceSpread(symbol: string, rows: readonly PriceRow[], away: Away, names: readonly string[]): PriceSpread | null {
  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));
  const own = bySymbol.get(symbol);
  const measure = own ? priceMeasure(own) : null;
  if (!own || !measure) return null;
  const read = (row: PriceRow) => (measure === 'profit' ? row.pe : row.priceToSales);
  const others: number[] = [];
  const leftOut: PriceSpread['leftOut'] = { loss: 0, none: 0, old: 0, differ: 0 };
  for (const name of new Set(names)) {
    if (name === symbol) continue;
    const row = bySymbol.get(name);
    const value = row ? read(row) : null;
    if (usable(value)) others.push(value);
    else if (!row) leftOut[away[name] ?? 'none'] += 1;
    // A missing figure is not a loss: only a stored one of nought or less says there was no profit.
    else leftOut[measure === 'profit' && typeof value === 'number' && Number.isFinite(value) ? 'loss' : 'none'] += 1;
  }
  others.sort((a, b) => a - b);
  const context = priceContext(symbol, rows);
  return {
    measure, value: read(own)!, others, leftOut, context,
    half: context ? { from: along(others, 0.25), to: along(others, 0.75) } : null,
    ...(own.asOf ? { asOf: own.asOf } : {}), ...(own.source ? { source: own.source } : {}),
  };
}

export const leftOutCount = ({ leftOut }: Pick<PriceSpread, 'leftOut'>) => leftOut.loss + leftOut.none + leftOut.old + leftOut.differ;

/** "34.6 years of profit, near the middle". */
export function spreadTitle({ measure, value, context }: PriceSpread): string {
  if (!context) return 'Not enough to compare';
  const place = { dearer: 'dearer than most', cheaper: 'cheaper than most', middle: 'near the middle' }[context.place];
  return `${times(value)} years of ${measure}, ${place}`;
}

/** What the figure does not say, a sentence a line. */
export function spreadNotes({ measure, context }: PriceSpread): string[] {
  return [
    ...(measure === 'sales' ? ['It made no profit over the last 12 months, so its price is set against its sales.'] : []),
    ...(context?.place === 'cheaper'
      ? ['A low figure can mean trouble is expected.', 'It does not mean a bargain.']
      : ['A high figure can mean fast growth is expected.', 'It does not mean the price is wrong.']),
  ];
}

const edge = (value: number) => (value >= 10 ? value.toFixed(0) : times(value));
/** "19 to 39". */
export const halfWords = ({ from, to }: { from: number; to: number }) => `${edge(from)} to ${edge(to)}`;

/** How many columns have a width of their own. One more, at the end, holds everything past them. */
const COLUMNS = 16;
const WIDTHS = [0.5, 1, 2, 5, 10, 20, 50, 100];

export interface SpreadColumns {
  /** How many companies stand in each column, left to right. */
  counts: number[];
  /** The figures under the picture, and how far along each sits, in percent. */
  ticks: Array<{ label: string; at: number }>;
  /** Where the company and the middle half sit, in percent. */
  own: number;
  half: { from: number; to: number };
}

/** The picture's columns: the narrowest width that leaves no more than one company in ten past the last figure. */
export function spreadColumns({ value, others }: Pick<PriceSpread, 'value' | 'others'>, half: { from: number; to: number }): SpreadColumns {
  const most = along(others, 0.9);
  const width = WIDTHS.find((size) => size * COLUMNS >= most) ?? 10 ** Math.ceil(Math.log10(most / COLUMNS));
  const at = (figure: number) => (Math.min(figure / width, COLUMNS + 0.5) / (COLUMNS + 1)) * 100;
  const counts = Array.from({ length: COLUMNS + 1 }, () => 0);
  for (const other of others) counts[Math.min(COLUMNS, Math.floor(other / width))]! += 1;
  return {
    counts,
    ticks: [0, 4, 8, 12, 16].map((column) => ({ label: `${(column * width).toLocaleString('en-US')}${column === COLUMNS ? '+' : ''}`, at: (column / (COLUMNS + 1)) * 100 })),
    own: at(value),
    half: { from: at(half.from), to: at(half.to) },
  };
}
