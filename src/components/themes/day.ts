import { averageLine, averageMove, overTheRange, smallCapsDay, type AverageLine, type ClosesByName, type SmallCapsDay } from '@/components/smallcaps/day';
import { moveSide } from '@/lib/updates/flat-band';

/**
 * How each theme did on its newest finished day, for Themes (explore-themes-v3.html): the plain average of its
 * companies' moves, over the plain average of their last 30 days. Daily closes in, figures out: nothing is read here.
 */

/**
 * The least an average rests on, the rule the Turning chart on the same page has (workers/indicators/turning.py): three
 * companies, and six in ten of those listed in the US.
 */
const LEAST = 3;
const SHARE = 0.6;
export const LINE_DAYS = 30;

/** A theme's US-listed companies, each once. One listed abroad ("AI.PA") trades other days, so it is in no average. */
export const usListed = (symbols: readonly string[]): string[] => [...new Set(symbols.filter((symbol) => !symbol.includes('.')))];

export type ThemeFigures = {
  /** The average move on the day, in percent. */
  move: number;
  /** The average change since the first day of the line, in percent, a day at a time. */
  line: number[];
  /** How many companies the average is of. The move and the line are of the same ones. */
  counted: number;
};

/** The companies in a theme's average: those with a move on the day and closes all through the line. */
const countedIn = (listed: string[], closes: ClosesByName, on: SmallCapsDay): string[] =>
  [...overTheRange(listed.filter((symbol) => on.moves[symbol] !== undefined), closes, on.day, LINE_DAYS).keys()];

/** One theme on the day. Null where too few of its companies have closes for an average to stand for it. */
export function themeFigures(symbols: readonly string[], closes: ClosesByName, on: SmallCapsDay): ThemeFigures | null {
  const listed = usListed(symbols);
  const whole = countedIn(listed, closes, on);
  if (whole.length < Math.max(LEAST, SHARE * listed.length)) return null;
  const average = averageMove(whole, on);
  const line = averageLine(whole, closes, null, on.day, LINE_DAYS, LEAST);
  // Two decimal places is finer than the line can show, and keeps eleven of them small on a phone.
  return average && line ? { move: average.move, line: line.own.map((value) => Math.round(value * 100) / 100), counted: whole.length } : null;
}

/** One company is named when leaving it out takes this share of the theme's move away, and at least this many points. */
const CARRIED_SHARE = 1 / 3;
const CARRIED_POINTS = 0.5;

/** The one company that is much of a theme's move on the day, with the average of the others. Null when the move is shared. */
export function carriedBy(symbols: readonly string[], closes: ClosesByName, on: SmallCapsDay): { symbol: string; move: number; others: number } | null {
  const whole = countedIn(usListed(symbols), closes, on);
  const average = averageMove(whole, on);
  if (!average || whole.length <= LEAST) return null;
  const [most] = whole
    .map((symbol) => ({ symbol, move: on.moves[symbol]!, others: averageMove(whole.filter((other) => other !== symbol), on)!.move }))
    // Only a company pulling the average the way it went: one that held it back did not carry it.
    .filter(({ others }) => (average.move - others) * average.move > 0)
    .sort((a, b) => Math.abs(average.move - b.others) - Math.abs(average.move - a.others));
  if (!most) return null;
  const took = Math.abs(average.move - most.others);
  return took >= CARRIED_POINTS && took >= CARRIED_SHARE * Math.abs(average.move) ? most : null;
}

/** One theme's average over a longer or a shorter time, of the companies with closes all through it. */
export function themeLine(symbols: readonly string[], closes: ClosesByName, on: SmallCapsDay, days: number): AverageLine | null {
  return averageLine(usListed(symbols).filter((symbol) => on.moves[symbol] !== undefined), closes, null, on.day, days, LEAST);
}

export type ThemesDay = {
  /** The day most of the companies last closed on, "2026-12-24". */
  day: string;
  /** Each theme's figures, by its slug. A theme with too few closes is not in it. */
  themes: Record<string, ThemeFigures>;
};

/** Every theme on the one day. `companies` is each theme's tickers, by its slug. Null when none has an average. */
export function themesDay(closes: ClosesByName, companies: Record<string, readonly string[]>): ThemesDay | null {
  const on = smallCapsDay(closes);
  if (!on) return null;
  const themes: ThemesDay['themes'] = {};
  for (const [slug, symbols] of Object.entries(companies)) {
    const figures = themeFigures(symbols, closes, on);
    if (figures) themes[slug] = figures;
  }
  return Object.keys(themes).length ? { day: on.day, themes } : null;
}

/** How many themes rose, fell and stood still that day. */
export function themeSides({ themes }: ThemesDay): Record<'up' | 'down' | 'flat', number> {
  const sides = { up: 0, down: 0, flat: 0 };
  for (const { move } of Object.values(themes)) sides[moveSide(move)] += 1;
  return sides;
}
