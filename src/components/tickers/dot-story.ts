import { changeWords, priceWords, type Tone } from '@/components/tickers/candles';
import { finished, indexFor, type Closes } from '@/components/tickers/how-it-is-doing';
import type { NumberedDots } from '@/components/tickers/numbered-dots';
import type { NewItem } from '@/components/tickers/what-is-new';
import { listed } from '@/components/tickers/where-a-dot-sits';
import { currencySign, formatSessionDay } from '@/lib/format';
import { clockOn, exchangeOf, isTradingDayOn, type Exchange } from '@/lib/market-calendar';

/**
 * What opens under the chart when a numbered dot is pressed (mockups/company-page-dots-v3.html, frames 2, 2c and 2d):
 * what happened and when, why the dot is a day later when it is, and the closes either side of it. Pure: every close is
 * one the chart already holds, and nothing is read for it.
 *
 * - Two trading days each side. A day the market traded and the source has no close for stays in the table as "No close",
 *   and the day after it has no move, because that would span two days. Where the calendar does not say if a day was
 *   traded, no close is called missing.
 * - Nothing here says the price moved because of what happened.
 */
export interface StoryDay {
  day: string;
  /** "Fri 11 Dec". */
  name: string;
  /** "Filed after this close", on the day it came out. */
  note?: string;
  /** "351.80". Null when the source has no close for the day. */
  close: string | null;
  move: { text: string; tone: Tone } | null;
  /** The day the dot sits on. */
  marked: boolean;
}

export interface DotStory {
  number: number;
  title: string;
  /** "Filed Thu 10 Dec, 4:20pm New York · US$412m". */
  when: string;
  /** "After the close, so it sits on Friday." Absent when the dot is on the item's own day. */
  why?: string;
  /** Over the closes: "US$", or "Close" when Lyra cannot name the currency. */
  unit: string;
  days: StoryDay[];
  /** One sentence each. */
  foot: string[];
  source: { label: string; href: string };
  /** What else shares this dot, results first and then the newest, because it would sit too close to have its own. */
  others: Array<{ id: string; title: string; when: string; href: string }>;
}

const EACH_SIDE = 2;
const PLACE: Record<Exchange, string> = { US: 'New York', ASX: 'Sydney' };

const dayAfter = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
const weekday = (day: string) => new Intl.DateTimeFormat('en-AU', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
/** "4:20pm", from minutes past midnight. */
const timeWords = (minutes: number) => `${((Math.floor(minutes / 60) + 11) % 12) + 1}:${String(minutes % 60).padStart(2, '0')}${minutes < 720 ? 'am' : 'pm'}`;

/** The day and time it came out on the exchange's own clock, or null for something dated by its own day. */
const cameOut = (item: NewItem, exchange: Exchange) => (item.dated?.kind === 'published' && 'at' in item.dated ? clockOn(new Date(item.dated.at), exchange) : null);
const verb = (item: NewItem) => (item.kind === 'results' ? 'Announced' : 'Filed');

function whenWords(item: NewItem, exchange: Exchange): string {
  const out = cameOut(item, exchange);
  const when = out ? `${verb(item)} ${formatSessionDay(out.date)}, ${timeWords(out.minutes)} ${PLACE[exchange]}` : `${item.kind === 'insider' ? 'Bought' : 'Signed'} ${formatSessionDay(item.day)}`;
  return item.value ? `${when} · ${item.value}${item.valueNote ? ` ${item.valueNote}` : ''}` : when;
}

/** The days around one session, and what to say under them. Shared by every mark on the line that opens a table. */
export function daysAround(session: string, own: Closes, symbol: string, noteOn: (day: string) => string | undefined = () => undefined): Pick<DotStory, 'days' | 'foot'> {
  const { dates, closes } = finished(own);
  const closeOn = new Map(dates.map((day, place) => [day, closes[place]!]));
  const [first, last] = [dates[0] ?? session, dates[dates.length - 1] ?? session];
  const exchange = exchangeOf(symbol);
  // Lyra has the trading calendar of the US and Australia only.
  const known = indexFor(symbol) !== null;
  const traded = (day: string) => closeOn.has(day) || (known && listed(day, exchange) && isTradingDayOn(day, exchange));
  const beside = (from: string, by: 1 | -1, most: number): string[] => {
    const found: string[] = [];
    for (let day = dayAfter(from, by); day >= first && day <= last && found.length < most; day = dayAfter(day, by)) if (traded(day)) found.push(day);
    return found;
  };
  const after = beside(session, 1, EACH_SIDE);
  const days = [...beside(session, -1, EACH_SIDE).reverse(), session, ...after].map((day): StoryDay => {
    const close = closeOn.get(day);
    const before = closeOn.get(beside(day, -1, 1)[0] ?? '');
    const note = noteOn(day);
    return {
      day,
      name: formatSessionDay(day),
      ...(note ? { note } : {}),
      close: close === undefined ? null : priceWords(close, 'unknown'),
      move: close !== undefined && before !== undefined && before > 0 ? changeWords((close / before - 1) * 100) : null,
      marked: day === session,
    };
  });
  const missing = days.filter(({ close }) => close === null).length;
  const since = after.filter((day) => closeOn.has(day)).length;
  const foot = [
    ...(missing === 0 ? [] : missing === 1 ? ['One close is missing at the source.', 'Lyra does not fill it in.'] : [`${missing} closes are missing at the source.`, 'Lyra does not fill them in.']),
    ...(after.length >= EACH_SIDE ? [] : [since === 0 ? 'No close since.' : 'Only one close since.']),
  ];
  return { days, foot: foot.length > 0 ? foot : ['Lyra does not say why a price moved.'] };
}

export const unitOf = (currency: string | null) => (currency && /^[A-Z]{3}$/.test(currency) ? currencySign(currency) : 'Close');

/** One story for each dot, by its number. `items` are the rows the dots were numbered from, newest first. */
export function dotStories(items: readonly NewItem[], { dots, rows }: NumberedDots, own: Closes, symbol: string, currency: string | null): Record<number, DotStory> {
  const exchange = exchangeOf(symbol);
  return Object.fromEntries(
    dots.flatMap(({ number, session, title, href }) => {
      // The dot is on the results' day when results are among the rows that share it (`numberDots`).
      const [item, ...others] = items.filter(({ id }) => rows[id] === number).sort((a, b) => Number(b.kind === 'results') - Number(a.kind === 'results'));
      if (!item) return [];
      const out = cameOut(item, exchange);
      const why = out && session > out.date ? `${isTradingDayOn(out.date, exchange) ? 'After the close' : 'The market was shut that day'}, so it sits on ${weekday(session)}.` : undefined;
      const story: DotStory = {
        number,
        title,
        when: whenWords(item, exchange),
        ...(why ? { why } : {}),
        unit: unitOf(currency),
        ...daysAround(session, own, symbol, (day) => (out?.date === day ? `${verb(item)} ${session === day ? 'before' : 'after'} this close` : undefined)),
        source: { label: item.kind === 'contract' ? 'Open the award record' : 'Open the filing at SEC', href: href ?? item.href },
        others: others.map((other) => ({ id: other.id, title: other.short ?? other.title, when: whenWords(other, exchange), href: other.dotHref ?? other.href })),
      };
      return [[number, story] as const];
    }),
  );
}
