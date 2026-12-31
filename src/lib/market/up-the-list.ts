import { dateWords } from '@/lib/date-words';
import { dayLabel } from '@/lib/local-day';
import { byScoreThenTicker } from '@/lib/score-words';

/**
 * What changed in the Radar's top eight over five closes (chart-options-4-5-6, option 6). The order is the Radar's
 * own: score, highest first, and by ticker where two names are level. Pure: the scores come in, places go out.
 *
 * A name is placed only when it has a score on every one of the five days. One with a day missing would look as if it
 * had left the eight, so it is left out and named.
 */
export const TOP = 8;
export const CLOSES = 5;
/** Under this share of the Radar's names scored on all five days, its top eight is not known. */
export const COVER = 0.8;
/** A name still in the eight is said to have moved when it is this many places from where it was. */
export const MOVED = 3;

export interface DayScore {
  day: string;
  score: number;
}

export interface ListName {
  symbol: string;
  /** Its place at each close, 1 to 8, oldest first; null on a day it was not in the eight. */
  places: Array<number | null>;
  /** Its score at the last close, for a name still in the eight. */
  score: number | null;
  /** The one name that climbed most, the highest name that is new, or neither. */
  part: 'climbed' | 'new' | 'other';
}

/** A name whose place changed between the first close and the last, with its score at each: the reason it moved. */
export interface PlaceChange {
  symbol: string;
  kind: 'joined' | 'left' | 'moved';
  from: number;
  to: number;
  /** Its place at each end; null outside the eight. */
  places: [number | null, number | null];
}

export interface UpTheList {
  days: string[];
  names: ListName[];
  /** The answer, a sentence to a line. */
  answer: string[];
  climbed: string | null;
  joined: string | null;
  /** What a screen reader hears in place of the chart. */
  label: string;
  /** Names with no score on one of the days. */
  leftOut: string[];
  /** How many names were ranked, and out of how many. The same names at all five closes. */
  ranked: number;
  of: number;
  /** Every name that joined, left or moved MOVED places or more, first close against last. */
  changes: PlaceChange[];
}

const ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
const nth = (place: number) => ORDER[place - 1]!;
const parts = (day: string) => dateWords(new Date(`${day}T12:00:00Z`), 'UTC')!;
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' });

/** "17 to 23 Dec", or "30 Dec to 6 Jan" across a month's end. With `named`, "Thu 17 to Wed 23 Dec". */
export function spanWords(days: string[], named = false): string {
  const [from, to] = [parts(days[0]!), parts(days.at(-1)!)];
  const start = `${named ? `${from.weekday} ` : ''}${from.day}${from.month === to.month ? '' : ` ${from.month}`}`;
  return `${start} to ${named ? dayLabel(days.at(-1)!) : `${to.day} ${to.month}`}`;
}

/** The day of the month, for the head of each column. */
export const dayNumber = (day: string) => String(Number(day.slice(8)));

export function missingScores(symbols: readonly string[]): string {
  const shown = symbols.slice(0, 4).join(', ');
  const extra = symbols.length > 4 ? ` and ${symbols.length - 4} more` : '';
  return `${symbols.length} ${symbols.length === 1 ? 'name' : 'names'} left out for missing scores: ${shown}${extra}.`;
}

/** "Ranked 97 of 99 names, the same ones at every close." */
export const rankedWords = ({ ranked, of }: Pick<UpTheList, 'ranked' | 'of'>): string =>
  `Ranked ${ranked} of ${of} names, the same ones at every close.`;

/**
 * Why names changed place, a sentence for each kind: every one with its score at the first close and the last. Where a
 * name's own score did not move it, the other names' scores did, and it says so.
 */
export function changeReasons(changes: readonly PlaceChange[]): string[] {
  const said = ({ symbol, from, to, kind, places }: PlaceChange) => {
    const up = kind === 'joined' || (kind === 'moved' && places[1]! < places[0]!);
    const others = up ? to <= from && ', others fell' : to >= from && ', others rose';
    return `${symbol} (${from} to ${to}${others || ''})`;
  };
  const line = (kind: PlaceChange['kind'], words: string) => {
    const named = changes.filter((one) => one.kind === kind);
    return named.length ? [`${words}: ${named.map(said).join(', ')}.`] : [];
  };
  return [...line('joined', 'Joined'), ...line('left', 'Left'), ...line('moved', `Moved ${MOVED} places or more`)];
}

/** Null when there are not five closes, or too few of the names have a score on all of them. */
export function upTheList(scores: ReadonlyArray<{ symbol: string; days: readonly DayScore[] }>): UpTheList | null {
  const held = new Map<string, number>();
  for (const { days } of scores) for (const { day } of days) held.set(day, (held.get(day) ?? 0) + 1);
  // A close is one most of the names have, so one name's stray day is never a column.
  const days = [...held].filter(([, names]) => names > scores.length / 2).map(([day]) => day).sort().slice(-CLOSES);
  if (days.length < CLOSES) return null;

  const placed: Array<{ symbol: string; at: number[] }> = [];
  const leftOut: string[] = [];
  for (const { symbol, days: own } of scores) {
    const at = days.map((day) => own.find((one) => one.day === day)?.score);
    if (at.every((score): score is number => typeof score === 'number' && Number.isFinite(score))) placed.push({ symbol, at });
    else leftOut.push(symbol);
  }
  // However the scan listed them, the words name the same ones first.
  leftOut.sort();
  if (placed.length < TOP || placed.length < COVER * scores.length) return null;

  const eights = days.map((_, i) =>
    placed.map(({ symbol, at }) => ({ symbol, score: at[i]! })).sort(byScoreThenTicker).slice(0, TOP).map(({ symbol }) => symbol));
  const place = (symbol: string, i: number) => eights[i]!.indexOf(symbol) + 1 || null;
  const last = CLOSES - 1;
  const now = eights[last]!;

  const climbs = now.flatMap((symbol) => {
    const from = place(symbol, 0);
    return from && from > place(symbol, last)! ? [{ symbol, by: from - place(symbol, last)! }] : [];
  });
  // The list is in today's order, so of two that climbed as far the higher one is named.
  const climbed = climbs.sort((a, b) => b.by - a.by)[0]?.symbol ?? null;
  const joined = now.find((symbol) => !eights[0]!.includes(symbol)) ?? null;
  /** The first day of the run a name in today's eight is on. */
  const since = (symbol: string) => {
    let i = last;
    while (i > 0 && place(symbol, i - 1)) i -= 1;
    return days[i]!;
  };

  const answer = [
    ...(climbed ? [`${climbed} climbed from ${nth(place(climbed, 0)!)} to ${nth(place(climbed, last)!)}.`] : []),
    ...(joined ? [`${joined} is new since ${weekday(since(joined))}.`] : []),
  ];
  // With no one new and no one higher, every name is where it was.
  if (answer.length === 0) answer.push(`The same eight names, in the same order, as ${dayLabel(days[0]!)}.`);

  const seen = [...new Set(eights.flat())];
  const names = seen.map((symbol): ListName => ({
    symbol,
    places: days.map((_, i) => place(symbol, i)),
    score: now.includes(symbol) ? placed.find((one) => one.symbol === symbol)!.at[last]! : null,
    part: symbol === climbed ? 'climbed' : symbol === joined ? 'new' : 'other',
  }));
  const scoresOf = new Map(placed.map(({ symbol, at }) => [symbol, at]));
  const changes = [...now, ...eights[0]!.filter((symbol) => !now.includes(symbol))].flatMap((symbol): PlaceChange[] => {
    const places: PlaceChange['places'] = [place(symbol, 0), place(symbol, last)];
    const kind = places[0] === null ? 'joined' : places[1] === null ? 'left' : Math.abs(places[0] - places[1]) >= MOVED ? 'moved' : null;
    const at = scoresOf.get(symbol)!;
    return kind ? [{ symbol, kind, from: at[0]!, to: at[last]!, places }] : [];
  });
  const gone = names.filter(({ score }) => score === null).map(({ symbol, places }) => `${symbol} left after ${weekday(days.filter((_, i) => places[i] !== null).at(-1)!)}.`);
  const others = now.filter((symbol) => symbol !== joined && !eights[0]!.includes(symbol)).map((symbol) => `${symbol} is new since ${weekday(since(symbol))}.`);
  return {
    days,
    names,
    answer,
    climbed: climbed && `${nth(place(climbed, 0)!)} to ${nth(place(climbed, last)!)}`,
    joined: joined && `new on ${parts(since(joined)).weekday}`,
    label: [
      'Top eight among stocks scored at all five closes.',
      'List filters don’t change this chart.',
      `Scores at the ${dayLabel(days[last]!)} close: ${now.map((symbol, i) => `${i + 1} ${symbol} ${names.find((one) => one.symbol === symbol)!.score}`).join(', ')}.`,
      rankedWords({ ranked: placed.length, of: scores.length }),
      ...(leftOut.length ? [missingScores(leftOut)] : []),
      ...answer, ...others, ...gone, ...changeReasons(changes),
    ].join(' '),
    leftOut,
    ranked: placed.length,
    of: scores.length,
    changes,
  };
}
