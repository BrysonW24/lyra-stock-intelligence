/** What Latest news says about each thing on it, as explore-wire-v3.html draws it: what happened, where it came from and when. */
import { MARKET_DAY_ZONE } from '@/lib/calendar';
import type { FeedItem, FeedKind } from '@/lib/feed';
import { DEFAULT_DAY_ZONE, dayLabel, localDayIso } from '@/lib/local-day';
import { STATUS_WORD } from '@/lib/score-words';
import { validTimezone } from '@/lib/timezone';
import type { SignalChangeRead } from '@/types/scanner';

/** Each kind's colour in the bar and on its rows. Never the kit's green: a row's price beside it is green when it is up. */
export const KIND_SLOT: Record<FeedKind, number> = { signal: 0, news: 1, event: 4 };

/** A status inside a sentence: "Eased to no setup". */
const inSentence = (status: keyof typeof STATUS_WORD) => (status === 'no_signal' ? 'no setup' : STATUS_WORD[status]);

/**
 * What happened, under the company it happened to: "Moved to Strong", the headline, or the event. A signal moved only
 * when the status before is known and different; otherwise the score is what moved, and its figures are one tap down.
 * An event, or an older signal kept without its figures, says its own words without the ticker it stands under.
 */
export function whatWords(item: FeedItem): string {
  const { kind, read, text, ticker } = item;
  if (kind === 'news') return text;
  if (read) {
    const up = read.score >= read.was;
    return read.wasStatus && read.wasStatus !== read.status
      ? `${up ? 'Moved' : 'Eased'} to ${inSentence(read.status)}`
      : `Score ${up ? 'rose' : 'fell'}, ${read.wasStatus ? 'still' : 'now'} ${inSentence(read.status)}`;
  }
  const own = ticker && text.toUpperCase().startsWith(`${ticker.toUpperCase()} `) ? text.slice(ticker.length + 1) : text;
  return own.charAt(0).toUpperCase() + own.slice(1);
}

/** Whether a row is about any of these names. A story can be about several companies and stands under one. */
export const isAbout = (item: FeedItem, names: readonly string[]): boolean =>
  (item.tickers ?? (item.ticker ? [item.ticker] : [])).some((ticker) => names.includes(ticker));

/** The other companies a story is about: "Also AMD, MU", three at most and then how many more. */
export function alsoWords({ ticker, tickers = [] }: FeedItem): string | undefined {
  const others = tickers.filter((each) => each !== ticker);
  if (others.length === 0) return undefined;
  return `Also ${others.slice(0, 3).join(', ')}${others.length > 3 ? ` and ${others.length - 3} more` : ''}`;
}

/** Where a row came from: "Signal", "Event", or a headline's publisher. */
export function fromWords(item: FeedItem, hasLink: boolean): string {
  return [
    item.kind === 'news' ? item.source : item.kind === 'signal' ? 'Signal' : 'Event',
    item.kind === 'news' && !item.sample && !hasLink ? 'no link stored' : undefined,
    item.sample ? 'sample' : undefined,
  ].filter(Boolean).join(' · ');
}

/** The status and the score before an opened change: "Was Forming · score 88, up from 82". A status that was not kept is not mentioned. */
export function beforeWords({ score, was, status, wasStatus }: SignalChangeRead): string {
  const scores = score === was ? `score ${score}` : `score ${score}, ${score > was ? 'up' : 'down'} from ${was}`;
  if (!wasStatus) return scores.charAt(0).toUpperCase() + scores.slice(1);
  return `${wasStatus === status ? `${STATUS_WORD[status]} before too` : `Was ${STATUS_WORD[wasStatus]}`} · ${scores}`;
}

/** "9:05am" in a zone. */
export function clockIn(iso: string, zone?: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return new Intl.DateTimeFormat('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: validTimezone(zone) ?? DEFAULT_DAY_ZONE }).format(at).replace(/\s/g, '').toLowerCase();
}

/** "13 Dec" for a day. */
const dayMonth = (day: string) => dayLabel(day).replace(/^\w+ /, '');

/** True of a daily score: it moved at a close, and the row's own time is only when Lyra last read prices. */
const isDaily = (item: FeedItem) => item.kind === 'signal' && item.read?.basis === 'daily';

/** The close a daily score was read from: "Fri 18 Dec close". Undefined for a scan's score, or a day the read does not know. */
export const closeWords = (item: FeedItem): string | undefined => (isDaily(item) && item.read?.day ? `${dayLabel(item.read.day)} close` : undefined);

/**
 * The day an item belongs to: the reader's day for something that happened at a time, an event's own date, and for a
 * daily score the exchange's day it closed on, however long ago that was and whenever prices were last read.
 */
export function dayOf(item: FeedItem, zone?: string): string {
  if (item.kind === 'event') return item.time.slice(0, 10);
  return (isDaily(item) && item.read?.day) || localDayIso(new Date(item.time), zone);
}

/** The scan or the close an opened change was read at: "At the 9:05am scan, Thu 24 Dec". */
export function atWords(item: FeedItem, zone?: string): string {
  if (isDaily(item)) return `At the ${closeWords(item) ?? 'last close'}`;
  return `At the ${clockIn(item.time, zone)} scan, ${dayLabel(dayOf(item, zone))}`;
}

/** When, at the end of a row: a time of day, the close for a daily score, and an event's own time where one is published. */
export function whenWords(item: FeedItem, zone?: string): string | undefined {
  if (item.kind === 'event') return item.clock?.split(' ')[0];
  if (isDaily(item)) return item.read?.day ? 'At the close' : undefined;
  return clockIn(item.time, zone);
}

/** Did this headline come out on the day of the change? A close belongs to its exchange's day, so the headline is dated there too. */
export function sameDayAs(signal: FeedItem, headline: FeedItem, zone?: string): boolean {
  const market = /\.AX$/i.test(signal.ticker ?? '') ? MARKET_DAY_ZONE.au : MARKET_DAY_ZONE.us;
  return dayOf(headline, closeWords(signal) ? market : zone) === dayOf(signal, zone);
}

const dayBefore = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** The name of a day's card: "Today" (the card at the top has its date), "Yesterday, Wed 23 Dec", then "Tue 22 Dec". */
export function dayHeading(day: string, todayIso: string): string {
  if (day === todayIso) return 'Today';
  return day === dayBefore(todayIso) ? `Yesterday, ${dayLabel(day)}` : dayLabel(day);
}

/** Each day with its items, newest day first. A date with no time of its own follows what happened at a time. */
export function byDay(items: FeedItem[], zone?: string): { day: string; items: FeedItem[] }[] {
  const days = new Map<string, FeedItem[]>();
  for (const item of items) {
    const day = dayOf(item, zone);
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return [...days]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, all]) => ({ day, items: [...all.filter((item) => item.kind !== 'event'), ...all.filter((item) => item.kind === 'event')] }));
}

/** "9:05am" for today, "9:05am, 12 Dec" for any other day. */
const momentIn = (iso: string, zone?: string, todayIso?: string) => {
  const day = localDayIso(new Date(iso), zone);
  return day === todayIso ? clockIn(iso, zone) : `${clockIn(iso, zone)}, ${dayMonth(day)}`;
};

/**
 * Where the signal rows came from: "Scores at the Fri 18 Dec close, Yahoo Finance prices read 1:41pm" for daily scores, "Scan 9:05am"
 * for a stored scan's. Exchanges close on different days, so each close among the rows is named.
 */
function scoresWords(signals: FeedItem[], zone?: string, todayIso?: string): string[] {
  const newest = (rows: FeedItem[]) => rows.map((item) => item.time).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const daily = signals.filter(isDaily);
  const closes = [...new Set(daily.flatMap((item) => item.read?.day ?? []))].sort().map(dayLabel);
  const pricesRead = newest(daily);
  const scan = newest(signals.filter((item) => !isDaily(item)));
  return [
    ...(pricesRead ? [`${closes.length ? `Scores at the ${closes.join(' and ')} ${closes.length > 1 ? 'closes' : 'close'}, Yahoo Finance prices` : 'Yahoo Finance prices'} read ${momentIn(pricesRead, zone, todayIso)}`] : []),
    ...(scan ? [`Scan ${momentIn(scan, zone, todayIso)}`] : []),
  ];
}

/**
 * The foot of the page: the scores, then "Headlines: Finnhub, read 5:34pm, 12 Dec". Only what was really read is named.
 * `priced` says a row shows a price, which is named here unless the scores' own words already name where prices come from.
 */
export function sourceWords(items: FeedItem[], newsReadAt: string | null | undefined, zone?: string, todayIso?: string, priced = false): string | undefined {
  const live = items.filter((item) => !item.sample);
  const news = live.some((item) => item.kind === 'news');
  const read = newsReadAt && Number.isFinite(Date.parse(newsReadAt)) ? `, read ${momentIn(newsReadAt, zone, todayIso)}` : '';
  const signals = live.filter((item) => item.kind === 'signal');
  const prices = priced && !signals.some(isDaily) ? ['Prices: Yahoo Finance'] : [];
  return [...scoresWords(signals, zone, todayIso), ...prices, ...(news ? [`Headlines: Finnhub${read}`] : [])].join(' · ') || undefined;
}
