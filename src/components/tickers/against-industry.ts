import type { IndustrySpan, IndustryView, LeftOutPeer } from '@/lib/market/against-industry';
import type { Move } from '@/lib/market/moves';
import { formatSignedPercent } from '@/lib/format';
import { noYear, withWeekday, writtenDay } from '@/lib/local-day';

/** The words and the columns of "Against its industry" (mockups/stock-against-industry-v3.html). Pure: every figure arrives worked out. */

export const AGAINST_TITLE = 'Against its industry';

export const industryHref = (symbol: string) => `/tickers/${encodeURIComponent(symbol)}/industry`;

/** A move in tenths of a percent as it prints: "+2.4%", "-1.1%", and "0.0%" with no sign. */
export const moveText = (tenths: number) => (tenths === 0 ? '0.0%' : formatSignedPercent(tenths / 10));

export function aheadWords(ahead: number): string {
  if (ahead === 0) return 'Level with the middle';
  return `${(Math.abs(ahead) / 10).toFixed(1)} points ${ahead > 0 ? 'ahead' : 'behind'}`;
}

/** "3 fell, 1 level, 8 rose". A part with nobody in it is left out. */
export const breadthWords = ({ fell, level, rose }: { fell: number; level: number; rose: number }) =>
  [fell ? `${fell} fell` : null, level ? `${level} level` : null, rose ? `${rose} rose` : null].filter(Boolean).join(', ');

/** How the stock did against each of the others, one by one. */
export function placeAmong(symbol: string, mine: number, others: readonly Move[]): string {
  const under = others.filter(({ tenths }) => tenths < mine).length;
  if (mine === 0) return under ? `${symbol} did not move, and ${under} of them fell.` : `${symbol} did not move, and none of them fell.`;
  if (mine > 0) return under ? `${symbol} moved up more than ${under === others.length ? `all ${under}` : under} of them.` : `None of them did worse than ${symbol}.`;
  return under ? `${symbol} fell less than ${under === others.length ? `all ${under}` : under} of them.` : `None of them fell further than ${symbol}.`;
}

export const SPAN_NAME: Record<Exclude<IndustrySpan, 'close'>, string> = { '1M': 'One month', '3M': 'Three months', '1Y': 'One year' };

/** What the figure is over. The last session is called the last close only when it is; an older one says its day. */
export const spanLabel = ({ span, to }: Pick<IndustryView, 'span' | 'to'>, latest: boolean) =>
  span !== 'close' ? SPAN_NAME[span] : latest ? 'Last close' : `Close on ${withWeekday(to)}`;

/** The day a period starts on, with its year when that is not the year it ends in. */
export const sinceDay = (from: string, to: string) => (from.slice(0, 4) === to.slice(0, 4) ? noYear(from) : writtenDay(from));

export const eachTitle = ({ span, from, to }: Pick<IndustryView, 'span' | 'from' | 'to'>, latest: boolean) =>
  span !== 'close' ? `Each one, since ${sinceDay(from, to)}` : latest ? 'Each one, at the last close' : `Each one, on ${withWeekday(to)}`;

export const leftOutWords = ({ day }: LeftOutPeer, to: string) => (day === null ? 'Left out: its prices did not load' : `Left out: no close for ${sinceDay(day, to)}`);

export const fewWords = (others: number) => (others === 0 ? 'No others to compare.' : `Only ${others} ${others === 1 ? 'other' : 'others'} to compare.`);

const COLUMNS = 6;
/** Most logos a column draws. Past it the first nine and a count. */
const MOST = 10;

export interface StackColumn {
  /** Lowest move first, so the furthest up sits on top. */
  symbols: string[];
  /** How many more are in the column than are drawn. */
  more: number;
}

export interface Stack {
  columns: StackColumn[];
  /** The figure at each join between two columns, left to right. */
  joins: string[];
  /** Where the middle sits, in percent of the width. */
  middleAt: number;
}

/**
 * The companies in six columns, each one percentage point wide, with the middle in the third. A move past either end goes in the
 * end column, whose label then says "or less" or "or more". The stock is always among those drawn.
 */
export function stackOf(symbol: string, mine: number, middle: number, others: readonly Move[]): Stack {
  const low = Math.floor(middle / 10) - 2;
  const everyone = [...others, { symbol, tenths: mine }].sort((a, b) => a.tenths - b.tenths || (a.symbol < b.symbol ? -1 : 1));
  const inColumns: string[][] = Array.from({ length: COLUMNS }, () => []);
  for (const one of everyone) inColumns[Math.min(COLUMNS - 1, Math.max(0, Math.floor(one.tenths / 10) - low))]!.push(one.symbol);
  const under = everyone[0]!.tenths < low * 10;
  const over = everyone.at(-1)!.tenths >= (low + COLUMNS) * 10;
  return {
    columns: inColumns.map((symbols) => {
      if (symbols.length <= MOST) return { symbols, more: 0 };
      const first = symbols.slice(0, MOST - 1);
      const drawn = symbols.includes(symbol) && !first.includes(symbol) ? [...first.slice(0, -1), symbol] : first;
      return { symbols: drawn, more: symbols.length - drawn.length };
    }),
    joins: Array.from({ length: COLUMNS - 1 }, (_, at) => {
      const value = low + at + 1;
      const figure = `${value > 0 ? '+' : ''}${value}%`;
      return at === 0 && under ? `${figure} or less` : at === COLUMNS - 2 && over ? `${figure} or more` : figure;
    }),
    middleAt: ((middle - low * 10) / (COLUMNS * 10)) * 100,
  };
}
