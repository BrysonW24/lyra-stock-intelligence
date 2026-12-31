/**
 * An economy figure in the page's words: its name, its value, its period and what it moved by. No React and no
 * 'use client', so the page and what Ask Lyra is given (src/lib/ai/prompts/economy-facts.ts) say each figure the same way.
 */
import { earlierPeriod, gapPeriod, periodEndMonth, periodLabel, periodsApart } from '@/lib/economy/period';
import { THRESHOLDS } from '@/lib/economy/read';
import { economySeriesById } from '@/lib/economy/series';
import type { EconomyIndicator } from '@/lib/economy/types';
import { TWO_PLACES, primaryFigure } from './economy-format';

const LABELS: Record<string, string> = {
  cashRate: 'Cash rate', cpi: 'Inflation', cpiTrimmed: 'Trimmed mean', gdp: 'GDP growth', gdpPerCapita: 'GDP per person',
  productivity: 'Output per hour', realWages: 'What pay buys', wages: 'Wages', savingRatio: 'Household saving',
  incomePerCapita: 'Income per person', contribHousehold: 'Household spending', contribGovernment: 'Government services',
  contribPublicInvestment: 'Public investment', contribPrivateInvestment: 'Private investment', contribExports: 'Exports',
};

export function labelOf(i: EconomyIndicator) {
  return LABELS[i.id] ?? i.label;
}

/** What the page calls the figure with this id, before any figure is read. Null for an id no figure has. */
export function figureName(id: string): string | null {
  // Real wages are worked out from two series, so they have no series of their own.
  const label = id === 'realWages' ? LABELS.realWages : economySeriesById(id)?.label;
  return label ? LABELS[id] ?? label : null;
}

export function available(i: EconomyIndicator | undefined): i is EconomyIndicator {
  return !!i && i.provenance === 'live' && Number.isFinite(i.value);
}

/** A figure there is something to show for: read just now, or the last one read. Only `available` ones feed a move, a finding or a verdict. */
export function readable(i: EconomyIndicator | undefined): i is EconomyIndicator {
  return !!i && i.provenance !== 'unavailable' && Number.isFinite(i.value);
}

/** Whether the figure is its change over a year. Preserve the exact reporting period. A quarter's change and its annual
 * change can only share a tile if the published levels end in that same quarter. */
export function annual(i: EconomyIndicator) {
  return Number.isFinite(i.annual) && i.annualSpan.endsWith(i.period);
}

export function observation(i: EconomyIndicator, value: number) {
  return primaryFigure({ ...i, value, annual: Number.NaN });
}

export function amount(i: EconomyIndicator) {
  return annual(i) ? primaryFigure(i).replace(' over the year', '') : observation(i, i.value);
}

/** Growth over a year that its series gives as a plain percent. The page draws it with its sign, as explore-economy.html does ("Wages +3.5%", "Population +1.4%"). */
const SIGNED: ReadonlySet<string> = new Set(['wages', 'population']);

/** A reading as /economy draws it: `observation`, with a plus on growth that its series gives unsigned. What Ask is told keeps `observation`. */
export function drawnObservation(i: EconomyIndicator, value: number) {
  const words = observation(i, value);
  return SIGNED.has(i.id) && Number.parseFloat(words) > 0 ? `+${words}` : words;
}

/** A figure as /economy draws it on a tile and in its opened detail. */
export function drawnAmount(i: EconomyIndicator) {
  return SIGNED.has(i.id) ? drawnObservation(i, i.value) : amount(i);
}

/** The number `amount` shows: the change over the year when the tile is headlined by it, else the latest. */
export function shownValue(i: EconomyIndicator) {
  return annual(i) ? i.annual : i.value;
}

/** The period in short words: "Oct 2026", "Sep qtr 2026". */
export function shortPeriod(i: EconomyIndicator) {
  return shortLabel(i.period);
}

/** A period in the tile's short form: "Sep 2026", "Jun qtr 2026". */
export function shortLabel(period: string) {
  return periodLabel(period).replace(/^(\w{3})\w+/, '$1').replace('quarter', 'qtr');
}

export function when(i: EconomyIndicator) {
  // The RBA's monthly figure is the month's average, which can sit off its target ("4.83%" beside a 4.85% target).
  if (i.id === 'cashRate') return `${shortPeriod(i)} average`;
  const yearly = annual(i) || i.unit === 'yearChange' || ['cpi', 'cpiTrimmed', 'wages', 'realWages', 'population'].includes(i.id);
  return yearly ? `Year to ${shortPeriod(i)}` : shortPeriod(i);
}

/** Short words for a period without its year where that is this one, as the version 3 tiles write it: "Oct", "Sep qtr", "11 Dec". Last year's keeps it. */
export function dropYear(short: string, today?: string) {
  return today && short.endsWith(` ${today.slice(0, 4)}`) ? short.slice(0, -5) : short;
}

/** Two tiles say what the figure is as well as its period: a share of GDP, and a home loan rate that few people pay. */
const ON_TILE: Record<string, string> = { currentAccount: 'Of GDP', homeLoanRate: 'Standard variable' };

/** The name a figure carries on a tile and in a row. The cash rate is the month's average, which can sit off the RBA's target. */
export const drawnName = (i: EconomyIndicator) => (i.id === 'cashRate' ? 'Average cash rate' : labelOf(i));

/** The few words under a tile's line, as explore-economy-v3.html writes them: "Year to Oct", "Of GDP, Sep qtr". */
export function tileNote(i: EconomyIndicator, today?: string) {
  const covers = when(i).replace(shortPeriod(i), dropYear(shortPeriod(i), today)).replace(/ average$/, '');
  return ON_TILE[i.id] ? `${ON_TILE[i.id]}, ${covers}` : covers;
}

/** Said beside inflation, on the page and to Ask. */
export const RBA_AIM = `The RBA aims for ${THRESHOLDS.targetLow} to ${THRESHOLDS.targetHigh}%.`;

/** How a figure moved, in words, and which way: 1 up, -1 down, 0 when it did not move or there is nothing to compare. */
export type MoveWords = { text: string; move: -1 | 0 | 1 };

/** What a figure is, where its name alone does not say. The opened figure says it under the number. */
const NAMED: Record<string, string> = {
  homeLoanRate: 'Standard variable rate',
  commodityPrices: 'RBA index',
  termsOfTrade: 'Export against import prices',
  currentAccount: 'Share of GDP',
};

/** What Ask is told the figure is, where its name alone would mislead: the page's own words, and which cash rate it is. */
export function whatItIs(i: EconomyIndicator) {
  return i.id === 'cashRate' ? "The RBA's target averaged over the month, not today's target" : NAMED[i.id] ?? '';
}

/** Figures read beside another series: trimmed mean with inflation, population with GDP per person, hours worked with jobs growth. */
const COMPANION: Record<string, { id: string; label: string }> = {
  cpi: { id: 'cpiTrimmed', label: 'Trimmed mean' },
  gdpPerCapita: { id: 'population', label: 'Population' },
  jobsGrowth: { id: 'hoursWorked', label: 'Hours worked' },
};

/** Rates and shares quoted as a level, so a move is in percentage points ("Up 0.1 pts"). */
const LEVELS: ReadonlySet<string> = new Set(['cashRate', 'unemployment', 'underemployment', 'participation', 'savingRatio', 'bondYield10', 'homeLoanRate', 'currentAccount']);

const sign = (n: number): -1 | 0 | 1 => (n > 0 ? 1 : n < 0 ? -1 : 0);

/** The reading a month before the latest of a daily series; none when the history does not reach it. */
function monthBefore(i: EconomyIndicator) {
  const [year, month, day] = i.period.split('-').map(Number);
  if (!year || !month || !day) return undefined;
  const last = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  const target = new Date(Date.UTC(year, month - 2, Math.min(day, last))).toISOString().slice(0, 10);
  const earliest = new Date(Date.parse(target) - 7 * 86_400_000).toISOString().slice(0, 10);
  const before = (i.chartHistory ?? i.history).filter((point) => Number.isFinite(point.value) && point.period <= target);
  const point = before[before.length - 1];
  return point && point.period >= earliest ? point : undefined;
}

/** How the latest reading differs from the one before, in the render's words. `show` writes a reading: the page passes its own. */
function moveLine(i: EconomyIndicator, show: (i: EconomyIndicator, value: number) => string = observation): MoveWords {
  if (i.unit === 'usd') {
    // The dollar is read daily, so it is compared with a month before, as drawn ("Up 1.2% in a month").
    const back = monthBefore(i);
    if (!back) return { text: '', move: 0 };
    const shown = Number(((i.value / back.value - 1) * 100).toFixed(1));
    return shown === 0
      ? { text: 'No change in a month', move: 0 }
      : { text: `${shown > 0 ? 'Up' : 'Down'} ${Math.abs(shown).toFixed(1)}% in a month`, move: sign(shown) };
  }
  if (!Number.isFinite(i.previous)) return { text: '', move: 0 };
  const before = show(i, i.previous);
  // When the agency left a period out, the reading before is older than it looks: the line names its period.
  const gap = gapPeriod(i);
  const since = gap ? ` since ${shortLabel(gap)}` : '';
  // "No change since" would speak for the period left out as well: only the two readings are known to be the same.
  if (before === show(i, i.value)) return { text: gap ? `Same as ${shortLabel(gap)}` : 'No change', move: 0 };
  const move = sign(i.value - i.previous);
  const way = move > 0 ? 'Up' : 'Down';
  // A growth rate moves from one rate to another ("Up from +0.4%").
  if (!LEVELS.has(i.id)) return { text: `${way} from ${before}${gap ? ` in ${shortLabel(gap)}` : ''}`, move };
  // A level moves by the difference of the two figures as shown, so the words add up on screen.
  const places = TWO_PLACES.has(i.id) ? 2 : 1;
  const points = Math.abs(Number(i.value.toFixed(places)) - Number(i.previous.toFixed(places))).toFixed(places);
  const overAMonth = i.id === 'bondYield10' && /^\d{4}-\d{2}$/.test(i.period) && periodsApart(earlierPeriod(i), i.period) === 1;
  return { text: `${way} ${points} pts${overAMonth ? ' in a month' : since}`, move };
}

/** A yearly growth rate's own quarter ("+0.4% in the quarter"). */
function quarterLine(i: EconomyIndicator): MoveWords {
  const shown = Number(i.value.toFixed(i.value !== 0 && Math.abs(i.value) < 0.1 ? 2 : 1));
  return { text: `${observation(i, i.value)} in the quarter`, move: sign(shown) };
}

/** The series named beside a figure (trimmed mean beside inflation), when it was fetched. */
export function companionOf(i: EconomyIndicator, indicators: EconomyIndicator[]) {
  const named = COMPANION[i.id];
  const other = named ? indicators.find(({ id }) => id === named.id) : undefined;
  return named && available(other) ? { label: named.label, indicator: other } : undefined;
}

/**
 * A figure's companion series that was read and did not load. It has no tile of its own, so the figure's own
 * detail is the one place that can say so.
 */
export function companionMissing(i: EconomyIndicator, indicators: EconomyIndicator[]) {
  const named = COMPANION[i.id];
  const other = named ? indicators.find(({ id }) => id === named.id) : undefined;
  return named && other && !available(other) ? { label: named.label, indicator: other } : undefined;
}

/** The companion series in words ("Trimmed mean 3.6%"), or what the figure is ("Standard variable rate"); empty for the rest. */
export function companionWords(i: EconomyIndicator, indicators: EconomyIndicator[]) {
  const companion = companionOf(i, indicators);
  if (companion) {
    const other = companion.indicator;
    const period = i.period === other.period ? '' : ` (${when(other).replace('Year to ', '')})`;
    return `${companion.label} ${drawnAmount(other)}${period}`;
  }
  return NAMED[i.id] ?? '';
}

/**
 * The change under an opened figure's number, as explore-economy-v3.html frame 2 draws it ("Up from 4.7%"): the
 * quarter's own move for a yearly growth rate, else the change since the reading before.
 */
export function changeLine(i: EconomyIndicator, show: (i: EconomyIndicator, value: number) => string = observation): MoveWords {
  return annual(i) ? quarterLine(i) : moveLine(i, show);
}

export function monthlyIndex(period: string) {
  const [year, month] = periodEndMonth(period).split('-').map(Number);
  return year * 12 + month;
}

const placesOf = (words: string) => /\.(\d+)/.exec(words)?.[1]?.length ?? 0;

/** How far apart two readings are as printed, so the words add up on the screen: "+0.2 pts". */
function apartWords(now: string, before: string) {
  const places = Math.max(placesOf(now), placesOf(before));
  const apart = Number((Number.parseFloat(now) - Number.parseFloat(before)).toFixed(places));
  return apart === 0 ? 'No change' : `${apart > 0 ? '+' : '-'}${Math.abs(apart).toFixed(places)} pts`;
}

/** A figure inside a sentence: "+1.6%" reads as "1.6%" after "was", and a fall keeps its minus. */
const plain = (figure: string) => figure.replace(/^\+/, '');

/** One row of "What changed since the last figures": the figure now, the reading before it, and how far apart the two are. */
export type ChangeRow = { name: string; second: string; value: string; note: string };

/**
 * A figure against the reading before it, as explore-economy-v3.html frame 1d draws a row ("Inflation", "Oct · was 4.7%",
 * "4.9%", "+0.2 pts"). Null when there is no reading before it to compare with. When the agency left a period out
 * between the two, the row names the earlier one, and the same reading is never said to have held in between.
 */
export function changeRow(i: EconomyIndicator, today?: string): ChangeRow | null {
  const short = (period: string) => dropYear(shortLabel(period), today);
  if (i.unit === 'usd') {
    // Read daily, so it is compared with a month before, and quoted to two places, as its tile is.
    const back = monthBefore(i);
    if (!back) return null;
    const moved = Number(((i.value / back.value - 1) * 100).toFixed(1));
    return {
      name: labelOf(i),
      second: `${short(i.period)} · was US$${back.value.toFixed(2)} on ${short(back.period)}`,
      value: `US$${i.value.toFixed(2)}`,
      note: moved === 0 ? 'No change' : `${moved > 0 ? '+' : '-'}${Math.abs(moved).toFixed(1)}%`,
    };
  }
  const yearly = annual(i);
  // A year's growth is compared with the year to the quarter before. With only the quarters to compare, the name says so.
  const run = yearly && i.lineHistory ? i.lineHistory : i.history;
  const quarterly = yearly && run === i.history;
  const before = run[run.length - 2];
  if (!before || !Number.isFinite(before.value)) return null;
  const value = quarterly ? observation(i, i.value) : drawnAmount(i);
  const was = drawnObservation(i, before.value);
  const gap = periodsApart(before.period, i.period) === 1 ? '' : short(before.period);
  const note = apartWords(value, was);
  const same = note === 'No change';
  return {
    name: quarterly ? `${labelOf(i)} in the quarter` : drawnName(i),
    second: same ? short(i.period) : `${short(i.period)} · was ${plain(was)}${gap ? ` in ${gap}` : ''}`,
    value,
    // "No change" would speak for the period left out as well: only the two readings are known to be the same.
    note: same && gap ? `Same as ${gap}` : note,
  };
}
