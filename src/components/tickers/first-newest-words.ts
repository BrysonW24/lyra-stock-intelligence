/** The words of "First and newest" (mockups/figure-first-and-newest-v3.html): a quarter's name, two figures side by side, and what sets them apart. */
import { moneyWords } from '@/components/tickers/money-words';
import { standingOf, type FirstNewest, type Paired, type QuarterPair } from '@/lib/sec/first-newest';

export const PAIRED_NAMES: Record<Paired, string> = { sales: 'Sales', grossProfit: 'Gross profit', netIncome: 'Profit' };

const MONTHS = ['Jan', 'Feb', 'March', 'April', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
/** A quarter can end some days into the next month, or start late in the one before: 10 days in from each end is inside it. */
const inside = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000);
export const lastMonth = ({ periodEnd }: Pick<QuarterPair, 'periodEnd'>) => inside(periodEnd, -10);

/** "July to Sept 2025", or "Nov 2024 to Jan 2025" across a new year. */
export function quarterWords(quarter: Pick<QuarterPair, 'periodStart' | 'periodEnd'>): string {
  const [from, to] = [inside(quarter.periodStart, 10), lastMonth(quarter)] as const;
  const [year, toYear] = [from.getUTCFullYear(), to.getUTCFullYear()] as const;
  return `${MONTHS[from.getUTCMonth()]}${year === toYear ? '' : ` ${year}`} to ${MONTHS[to.getUTCMonth()]} ${toYear}`;
}

/** As `moneyWords`, with `more` extra decimal places. */
function sized(dollars: number, more: number): string {
  const size = Math.abs(dollars);
  if (!more || size < 999.5e3) return moneyWords(dollars);
  if (size >= 999.95e9) return `US$${(size / 1e12).toFixed(2 + more)}tn`;
  if (size >= 999.5e6) return `US$${(size / 1e9).toFixed(1 + more)}bn`;
  return `US$${(size / 1e6).toFixed((size >= 9.95e6 ? 0 : 1) + more)}m`;
}

/**
 * Figures side by side, never a sign. Two that differ never print the same: they take the decimal places they need, and
 * whole dollars when three more are not enough.
 */
export function besideWords(values: number[]): string[] {
  const apart = new Set(values.map((value) => Math.abs(value))).size;
  for (const more of [0, 1, 2, 3]) {
    const words = values.map((value) => sized(value, more));
    if (new Set(words).size === apart) return words;
  }
  return values.map((value) => `US$${Math.round(Math.abs(value)).toLocaleString('en-US')}`);
}

/** "First 4.6bn, newest 4.5bn", for a row under its quarter. */
export function pairWords(pair: FirstNewest | null, newest: 'newest' | 'now' = 'newest'): string {
  if (!pair?.first && !pair?.newest) return 'Not known';
  const known = [pair.first, pair.newest].flatMap((side) => (side ? [side.value] : []));
  const words = besideWords(known).map((text, place) => `${known[place]! < 0 ? 'a loss of ' : ''}${text.replace('US$', '')}`);
  const first = pair.first ? words[0]! : 'not known';
  const last = pair.newest ? words.at(-1)! : 'not known';
  return `First ${first}, ${newest} ${last}`;
}

/** What the newest figure is against the first, in one sentence. Null unless both are known and it was changed. */
export function differenceWords(pair: FirstNewest | null): string | null {
  if (!pair?.first || !pair.newest || standingOf(pair) !== 'changed') return null;
  const first = pair.first.value;
  const newest = pair.newest.value;
  if (first === newest) return 'It was changed, and later changed back.';
  const by = moneyWords(newest - first);
  if (first < 0 && newest < 0) return `The loss is ${by} ${newest > first ? 'smaller' : 'larger'} than first reported.`;
  return `${by} ${newest > first ? 'higher' : 'lower'} than first reported.`;
}

/** Growth on this quarter a year later, against each of its two figures. Null when the later one is not known, or any is nought or less. */
export function growthBoth(pair: FirstNewest | null, later: FirstNewest | null): { first: string; newest: string } | null {
  const first = pair?.first?.value ?? 0;
  const newest = pair?.newest?.value ?? 0;
  const now = later?.newest?.value ?? 0;
  if (first <= 0 || newest <= 0 || now <= 0 || first === newest) return null;
  const words = (before: number) => {
    const percent = Number(((now / before - 1) * 100).toFixed(1));
    return `${percent > 0 ? '+' : ''}${(percent === 0 ? 0 : percent).toFixed(1)}%`;
  };
  return { first: words(first), newest: words(newest) };
}

/**
 * Why the newest is not known. A last quarter is a year less nine months, and only one of the two was changed; or a later
 * report gives an amount that may be only a part of sales.
 */
export const changedWords = (pair: FirstNewest): string =>
  pair.part ? 'A later report gives another amount, which may be only part of its sales.'
  : pair.changedBy?.form.startsWith('10-K') ? 'The year was changed, not the quarter.' : 'Its first nine months were changed, not the year.';

/** Round marks for a scale that need not start at nought, highest first, with room past the lowest and the highest figure. */
export function marksFor(low: number, high: number): { marks: number[]; top: number; bottom: number } {
  const room = (high - low || Math.abs(high) || 1) * 0.15;
  const bottom = low - room;
  const top = high + room;
  const power = 10 ** Math.floor(Math.log10((top - bottom) / 3));
  const step = [1, 2, 5, 10].map((size) => size * power).find((size) => (top - bottom) / size <= 4) ?? 10 * power;
  const marks: number[] = [];
  for (let place = Math.floor(top / step); place * step >= bottom; place -= 1) marks.push(place * step);
  return { marks, top, bottom };
}

/** Marks in one unit, with only the decimals they need: "5bn", "4.5bn", "-50m". */
export function markWords(marks: number[]): string[] {
  const most = Math.max(...marks.map(Math.abs));
  const [unit, word] = most >= 1e12 ? [1e12, 'tn'] as const : most >= 1e9 ? [1e9, 'bn'] as const : most >= 1e6 ? [1e6, 'm'] as const : [1, ''] as const;
  return marks.map((mark) => (mark === 0 ? '0' : `${Number((mark / unit).toFixed(3))}${word}`));
}
