/**
 * What an economy figure's chart draws: its readings, the periods it can be shown over, its gridlines and the periods
 * along its foot. Every reading is one an agency published, or a year's change worked out from its published levels
 * (snapshot.ts). Nothing is filled in between two of them.
 */
import { markWords } from '@/components/tickers/candles';
import type { EconomyIndicator, EconomyObservation } from '@/lib/economy/types';
import { annual, available, drawnObservation, monthlyIndex, observation, readable, shortLabel } from './figure-words';

/** Whether the line is the figure's own measure. A year's growth with no yearly run has only each quarter's to draw. */
export const drawsItself = (i: EconomyIndicator) => !annual(i) || (i.lineHistory?.length ?? 0) > 1;

const finite = (run: EconomyObservation[]) => run.filter((point) => Number.isFinite(point.value));

/** The readings a figure's chart draws, oldest first. */
export const lineOf = (i: EconomyIndicator): EconomyObservation[] => finite(i.lineHistory ?? i.chartHistory ?? i.history);

const SPANS = [1, 3, 10].map((years) => ({ years, value: `${years}Y` }));

/** The period a chart opens on, and every tile's line: explore-economy-v3.html draws three years. */
export const FIRST_SPAN = '3Y';

const monthsOf = (line: EconomyObservation[]) => (line.length > 1 ? monthlyIndex(line[line.length - 1]!.period) - monthlyIndex(line[0]!.period) : 0);

/** Only the periods the readings cover, and Max where they reach further back than the longest of those. */
export function spansOf(line: EconomyObservation[]): string[] {
  if (line.length < 2) return [];
  const months = monthsOf(line);
  const covered = SPANS.filter(({ years }) => years * 12 <= months);
  const longest = covered.length ? covered[covered.length - 1]!.years * 12 : 0;
  return [...covered.map(({ value }) => value), ...(months > longest || !covered.length ? ['Max'] : [])];
}

/** The periods one switch offers for several charts: every one that any of them covers, shortest first. */
export function sharedSpans(lines: EconomyObservation[][]): string[] {
  const covered = new Set(lines.flatMap(spansOf));
  return [...SPANS.map(({ value }) => value), 'Max'].filter((value) => covered.has(value));
}

/** The readings inside a period, counted back from the newest one. Max, or a period with no length, is all of them. */
export function inSpan(line: EconomyObservation[], span: string | undefined): EconomyObservation[] {
  const years = SPANS.find(({ value }) => value === span)?.years;
  const last = line[line.length - 1];
  if (years === undefined || !last) return line;
  return line.filter((point) => monthlyIndex(last.period) - monthlyIndex(point.period) <= years * 12);
}

/**
 * A tile's or a row's small line: the figure's last three years, or as much of them as it has. None for a figure that was
 * kept, which would say it moved, and none where the line would be another measure than the figure over it.
 */
export function smallLine(i: EconomyIndicator): EconomyObservation[] {
  const line = available(i) && drawsItself(i) ? inSpan(lineOf(i), FIRST_SPAN) : [];
  return line.length > 1 ? line : [];
}

/** What a card says once of the small lines in it. "Up to" where one of them starts later than three years ago. */
export function linesSaid(indicators: EconomyIndicator[]): string | undefined {
  const lines = indicators.map(smallLine).filter((line) => line.length > 0);
  if (!lines.length) return undefined;
  return lines.every((line) => monthsOf(line) >= 36) ? '3 years' : 'up to 3 years';
}

/** A gridline in the figure's own unit: "+2%" for growth, "4.5%" for a rate, "US$0.66" for the dollar. */
export function markOf(i: EconomyIndicator, mark: number, marks: number[] = [mark]): string {
  const words = markWords(mark, marks);
  const sign = mark > 0 ? '+' : '';
  switch (i.unit) {
    case 'percentChange':
    case 'yearChange':
      return `${sign}${words}%`;
    case 'points':
      return `${sign}${words} pts`;
    case 'index':
      return words;
    case 'usd':
      return `US$${words}`;
    default:
      return `${words}%`;
  }
}

/** The first, middle and last period along the foot, or the two ends of a short line. A day is said by its month. */
export function footOf(line: EconomyObservation[]): string[] {
  if (line.length < 2) return [];
  const last = line.length - 1;
  return (line.length < 10 ? [0, last] : [0, Math.round(last / 2), last]).map((place) => shortLabel(line[place]!.period.replace(/^(\d{4}-\d{2})-\d{2}$/, '$1')));
}

/** One line of View readings: a period, its reading, and for a year's growth the quarter's own beside it. */
export type ReadingRow = { period: string; value: string; quarter?: string };

/** Every reading Lyra holds for the figure, newest first: those its chart draws, and the ones it is worked out or thinned from. */
export function readingsOf(i: EconomyIndicator): ReadingRow[] {
  const published = finite(i.chartHistory ?? i.history);
  if (annual(i) && drawsItself(i)) {
    const quarters = new Map(published.map((point) => [point.period, observation(i, point.value)]));
    return lineOf(i).map((point) => ({ period: point.period, value: observation(i, point.value), quarter: quarters.get(point.period) })).reverse();
  }
  const every = new Map([...lineOf(i), ...published].map((point) => [point.period, point.value]));
  return [...every].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([period, value]) => ({ period, value: drawnObservation(i, value) }));
}

/** The figures drawn as two lines on one chart, and what each line is called on it. */
const PAIRS: Record<string, { id: string; own: string; other: string }> = {
  gdp: { id: 'gdpPerCapita', own: 'Output', other: 'Per person' },
  cpi: { id: 'cpiTrimmed', own: 'Headline', other: 'Trimmed mean' },
};

export type FigurePair = { own: string; other: string; indicator: EconomyIndicator };

/** The figure drawn dashed beside this one. Only where the two cover the same period in the same way, and both have a line. */
export function pairOf(i: EconomyIndicator, indicators: EconomyIndicator[]): FigurePair | undefined {
  const pair = PAIRS[i.id];
  const other = pair ? indicators.find(({ id }) => id === pair.id) : undefined;
  if (!pair || !readable(i) || !readable(other)) return undefined;
  const alike = i.period === other.period && annual(i) === annual(other) && i.unit === other.unit && i.provenance === other.provenance;
  const drawn = [i, other].every((one) => drawsItself(one) && lineOf(one).length > 1);
  return alike && drawn ? { own: pair.own, other: pair.other, indicator: other } : undefined;
}
