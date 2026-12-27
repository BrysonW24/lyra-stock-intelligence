/**
 * A check-in: how confident a reader said they were in one holding on one day, from 1 to 5, and why in a line of their
 * own (holding-confidence-v3.html, holding_check_ins in migration 161). Only ever their own answer. Later each one is
 * set beside what the price did over the next 20 trading days. Pure: nothing here says whether they were right to be
 * confident, and nothing says to buy or sell.
 */
import { z } from 'zod';
import { footDays } from '@/lib/portfolio-first-card';
import { dayInWords, noYear, writtenDay } from '@/lib/local-day';
import { exchangeOf } from '@/lib/market-calendar';

export const LEVELS = [1, 2, 3, 4, 5] as const;
export type Level = (typeof LEVELS)[number];
/** One line. The table holds the same number. */
export const REASON_MAX = 120;
/** How far after a check-in the price is read again, in trading days. */
export const AFTER_DAYS = 20;
/** Lyra's bar for any count of its own: under this many it says "Too few to say". */
export const ENOUGH_CHECK_INS = 30;
/** A move this big in a day is worth asking about: the smallest of the move alerts. */
export const ASK_MOVE_PCT = 5;

export interface CheckIn {
  symbol: string;
  /** YYYY-MM-DD, the day in Sydney it was given. */
  day: string;
  level: Level;
  /** What the reader typed. Empty when they gave no reason. */
  reason: string;
}

const symbol = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9.-]{0,14}$/);
const level = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
/** A line: a pasted line break becomes a space. */
const reason = z.string().transform((text) => text.replace(/\s+/g, ' ').trim()).pipe(z.string().max(REASON_MAX));

/** What a screen sends to save one. The day is never sent: whoever keeps it sets it. Any other field is refused. */
export const CheckInInput = z.object({ symbol, level, reason }).strict();

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const CheckInRow = z.object({ symbol, day, level, reason });

/** Stored rows as check-ins, newest first. One that makes no sense is left out. */
export function checkInsFrom(rows: unknown): CheckIn[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .flatMap((row) => {
      const read = CheckInRow.safeParse(row);
      return read.success ? [read.data] : [];
    })
    .sort((a, b) => b.day.localeCompare(a.day) || a.symbol.localeCompare(b.symbol));
}

/** The list with one more in it. A second answer for the same holding on the same day takes the first one's place. */
export const withCheckIn = (all: readonly CheckIn[], one: CheckIn): CheckIn[] =>
  checkInsFrom([one, ...all.filter((other) => other.symbol !== one.symbol || other.day !== one.day)]);

/** "4 of 5". */
export const levelWords = (value: number) => `${value} of 5`;
/** "Saved for Wed 23 Dec: 4 of 5". */
export const savedWords = ({ day: on, level: value }: Pick<CheckIn, 'day' | 'level'>) => `Saved for ${dayInWords(on)}: ${levelWords(value)}`;
/** "12 Nov", with its year when that is not this year's. */
export const checkInDay = (on: string, today: string) => (on.slice(0, 4) === today.slice(0, 4) ? noYear(on) : writtenDay(on));

/** Daily closes, oldest first, as /api/holdings/closes sends them. */
export interface DailyLine {
  dates: string[];
  closes: number[];
  lastDayFinished?: boolean;
}

/** Only finished days: a day still trading has no close yet. */
function finished(line: DailyLine): { dates: string[]; closes: number[] } {
  const end = line.lastDayFinished === false ? -1 : undefined;
  return { dates: line.dates.slice(0, end), closes: line.closes.slice(0, end) };
}

/** A share that stopped trading has no close near the day it was asked about. */
const NEAR_DAYS = 10;
const daysApart = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/**
 * The last close the reader could have known on the day of the check-in, by its place in the line. A session in New
 * York dated that day opens after midnight in Sydney, so for a US share it is the close before. -1 when there is none.
 */
export function closeKnownOn(dates: readonly string[], on: string, ofSymbol: string): number {
  const known = exchangeOf(ofSymbol) === 'ASX' ? (date: string) => date <= on : (date: string) => date < on;
  let place = -1;
  for (let at = 0; at < dates.length && known(dates[at]!); at += 1) place = at;
  return place >= 0 && daysApart(dates[place]!, on) <= NEAR_DAYS ? place : -1;
}

export type After =
  | { state: 'known'; pct: number }
  /** Not 20 trading days yet: how many have closed since. */
  | { state: 'waiting'; done: number }
  /** No close was read for that day. */
  | { state: 'unread' };

/** What the price did over the next 20 trading days. */
export function afterOf(checkIn: Pick<CheckIn, 'symbol' | 'day'>, line: DailyLine | null | undefined): After {
  if (!line) return { state: 'unread' };
  const { dates, closes } = finished(line);
  const from = closeKnownOn(dates, checkIn.day, checkIn.symbol);
  if (from < 0) return { state: 'unread' };
  const to = from + AFTER_DAYS;
  if (to >= closes.length) return { state: 'waiting', done: closes.length - 1 - from };
  const [start, end] = [closes[from]!, closes[to]!];
  return start > 0 && Number.isFinite(end) ? { state: 'known', pct: (end / start - 1) * 100 } : { state: 'unread' };
}

export interface PastRow {
  day: string;
  /** "12 Nov · 5 of 5". */
  name: string;
  reason: string;
  /** "+6.2%", or why there is none. */
  value: string;
  tone: 'up' | 'down' | 'flat';
  note: string;
}

export interface PastView {
  /** "6 so far". */
  count: string;
  /** "Too few to say", or how many were followed by a rise. */
  sub: string;
  rows: PastRow[];
  chart: { closes: number[]; days: string[]; feet: string[]; to: string; pins: number[]; up: boolean } | null;
}

/** Marks closer than this share of the line would sit on each other, so the first stands for them. */
const APART = 0.04;
/** At least this many closes are drawn, so one check-in made today still has a line to sit on. */
const LINE_DAYS = 30;

const signed = (pct: number) => `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;

function rowOf(checkIn: CheckIn, after: After, today: string): PastRow {
  const row = { day: checkIn.day, name: `${checkInDay(checkIn.day, today)} · ${levelWords(checkIn.level)}`, reason: checkIn.reason || 'No reason given' };
  if (after.state === 'known') {
    // Toned by the figure as it is printed, so "0.0%" is never green.
    const said = Number(after.pct.toFixed(1));
    return { ...row, value: signed(said), tone: said > 0 ? 'up' : said < 0 ? 'down' : 'flat', note: `next ${AFTER_DAYS} days` };
  }
  return after.state === 'waiting'
    ? { ...row, value: 'Not yet', tone: 'flat', note: `${after.done} of ${AFTER_DAYS} days` }
    : { ...row, value: '-', tone: 'flat', note: 'price not read' };
}

/** One holding's check-ins, newest first, against its price. `line` is null while it is read, or when it could not be. */
export function pastView(mine: readonly CheckIn[], line: DailyLine | null, today: string): PastView {
  const results = mine.map((checkIn) => afterOf(checkIn, line));
  const known = results.flatMap((after) => (after.state === 'known' ? [Number(after.pct.toFixed(1))] : []));
  const rose = known.filter((pct) => pct > 0).length;
  return {
    count: `${mine.length} so far`,
    sub: known.length < ENOUGH_CHECK_INS ? 'Too few to say' : `${rose} of ${known.length} were followed by a rise over ${AFTER_DAYS} days`,
    rows: mine.map((checkIn, at) => rowOf(checkIn, results[at]!, today)),
    chart: line ? chartOf(mine, line) : null,
  };
}

function chartOf(mine: readonly CheckIn[], line: DailyLine): PastView['chart'] {
  const { dates, closes } = finished(line);
  if (closes.length < 2) return null;
  const places = mine.map((checkIn) => closeKnownOn(dates, checkIn.day, checkIn.symbol)).filter((place) => place >= 0);
  const from = Math.max(0, Math.min(closes.length - LINE_DAYS, ...places));
  const days = dates.slice(from);
  const drawn = closes.slice(from);
  const pins: number[] = [];
  for (const place of places.map((at) => at - from).sort((a, b) => a - b)) {
    const before = pins[pins.length - 1];
    if (before === undefined || (place - before) / (drawn.length - 1) >= APART) pins.push(place);
  }
  return {
    closes: drawn,
    days,
    feet: footDays(days),
    to: days[days.length - 1]!,
    pins,
    up: drawn[drawn.length - 1]! >= drawn[0]!,
  };
}

/** How much of the price to read: a year, or five when the first check-in is older than that. */
export const closesFor = (mine: readonly CheckIn[], today: string): '1y' | '5y' => (mine.some(({ day: on }) => daysApart(on, today) > 330) ? '5y' : '1y');

/** The reader's latest check-in on each holding, for the one question Home may ask. */
export type LastCheckIn = Pick<CheckIn, 'symbol' | 'day'>;
