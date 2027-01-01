/**
 * The words and addresses the news feed and an opened story share. Plain functions, so the feed (a client
 * component) and the story page (a server component) say a day, a time and a name the same way.
 */
import { DEFAULT_DAY_ZONE, localDayIso, noYear, withWeekday } from '@/lib/local-day';
import type { TickerHype } from '@/lib/intelligence';
import { companyOf } from '@/lib/one-company';
import { clockIn } from '@/lib/timezone';

/** "Thu 11 Dec" for a day key (YYYY-MM-DD), a calendar day in the reader's zone. */
export const dayName = withWeekday;

/** "11 Dec" for a day key. */
export const shortDay = noYear;

/** When something happened, in the reader's own zone: "9:30am". Empty when the time cannot be read. */
export function timeOf(stamp: string, zone: string = DEFAULT_DAY_ZONE): string {
  const at = new Date(stamp);
  if (!Number.isFinite(at.getTime())) return '';
  try {
    return clockIn(at, zone);
  } catch {
    return '';
  }
}

/**
 * When the news was read, in the reader's zone: "today, 9:10am", or "Sat 12 Dec, 9:22am" for any other day. The day
 * alone when the time cannot be read, nothing for a bad stamp.
 */
export function readWords(stamp: string, zone: string = DEFAULT_DAY_ZONE, now: Date = new Date()): string {
  const at = new Date(stamp);
  if (!Number.isFinite(at.getTime())) return '';
  const read = localDayIso(at, zone);
  const day = read === localDayIso(now, zone) ? 'today' : dayName(read);
  const time = timeOf(stamp, zone);
  return time ? `${day}, ${time}` : day;
}

/** The address word that says a story was opened from its name's own page (?name=NVDA&from=ticker). */
export const FROM_TICKER = 'ticker';

/**
 * One story, opened on its own page. The name the feed was on rides along (?name=NVDA), so the story's back
 * arrow returns to that name's stories, and Show all (?names=all) keeps it. Opened from the name's own page
 * (`fromTicker`), the arrow returns there instead.
 */
export function storyHref(id: string, name?: string | null, allNames = false, fromTicker = false): string {
  const query = new URLSearchParams();
  if (name) query.set('name', name);
  if (name && fromTicker) query.set('from', FROM_TICKER);
  if (allNames) query.set('names', 'all');
  const rest = query.toString();
  return `/intelligence/${encodeURIComponent(id)}${rest ? `?${rest}` : ''}`;
}

/**
 * One name from the address, written as a ticker is: letters, digits, a dot or a dash. Anything else is no
 * name. A name given twice (?name=A&name=B) is read as its first.
 */
export function oneName(value: string | readonly string[] | null | undefined): string | null {
  const name = (typeof value === 'string' ? value : value?.[0])?.trim().toUpperCase();
  return name && /^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(name) ? name : null;
}

/** The feed with only the stories on one name. */
export const nameHref = (symbol: string): string => `/intelligence?name=${encodeURIComponent(symbol)}`;

/** One read writes all its counts within seconds of each other, and the next read is at least an hour later. */
const ONE_READ_MS = 10 * 60_000;
const countedAt = ({ computedAt }: TickerHype): number => Date.parse(computedAt ?? '');
/** When the newest counts were made; null for the sample, whose counts carry no time. */
const newestCount = (hypeMap: Record<string, TickerHype>): number | null => {
  const times = Object.values(hypeMap).map(countedAt).filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
};

/** The counts of the newest read. A company it got no answer for keeps an older count, which is never ranked beside these. */
function fromNewestRead(hypeMap: Record<string, TickerHype>): TickerHype[] {
  const newest = newestCount(hypeMap);
  return Object.values(hypeMap).filter((hype) => newest === null || newest - countedAt(hype) <= ONE_READ_MS);
}

/**
 * How many of these companies have no count from the newest read: one whose count is older, and one never counted. A
 * company read and found with no story was counted, so it is not one of them. A second share class is counted as its company.
 */
export function leftOutOfRead(counted: Record<string, string> | undefined, symbols: Iterable<string>): number {
  const times = Object.values(counted ?? {}).map((at) => Date.parse(at)).filter(Number.isFinite);
  if (!counted || times.length === 0) return 0;
  const newest = Math.max(...times);
  const inNewest = (symbol: string) => newest - Date.parse(counted[symbol] ?? '') <= ONE_READ_MS;
  const companies = new Map<string, boolean>();
  for (const symbol of symbols) {
    const company = companyOf(symbol);
    companies.set(company, companies.get(company) || inNewest(company) || inNewest(symbol));
  }
  return [...companies.values()].filter((read) => !read).length;
}

/** The names the most stories are about, most first: a count, never a score. Five at most, as Most talked about lists them. */
export const mostTalked = (hypeMap: Record<string, TickerHype>): TickerHype[] =>
  fromNewestRead(hypeMap).sort((a, b) => b.recentCount - a.recentCount || a.ticker.localeCompare(b.ticker)).slice(0, 5);

/** "1 name", "15 names". */
export const namesWord = (count: number): string => `${count} ${count === 1 ? 'name' : 'names'}`;

/**
 * Each listed name's company, which is its second line. A later list wins, so the live names can follow the
 * catalogue the app ships.
 */
export function companyNames(...lists: ReadonlyArray<ReadonlyArray<{ symbol: string; companyName?: string | null }>>): Record<string, string> {
  const names: Record<string, string> = {};
  for (const list of lists) {
    for (const { symbol, companyName } of list) {
      if (companyName && companyName !== symbol) names[symbol] = companyName;
    }
  }
  return names;
}
