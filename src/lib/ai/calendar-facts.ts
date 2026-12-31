/**
 * What the AI may know about dated events: only the stored calendar (company_events + market_calendar_events,
 * read the way /calendar and Home read it), never the bundled sample set. The block covers the next
 * ASK_CALENDAR_DAYS days from the reader's own day: the company asked about first, then their held and watched
 * names, then the scanned names, then market-wide dates, the soonest first within each (the order Home's events card
 * uses). When the company asked about has nothing in those days, its next stored date after them is given instead.
 * Each line says where it came from and the day it was read. A failed read is said as a failed read, and a
 * read with nothing in the window may say exactly that - never that nothing is coming beyond the window.
 * Listings are left to the LISTINGS block (ipo-facts.ts), so a listing is never stated twice.
 */
import { calendarReadWords, type CalendarEvent, type EventType } from '@/lib/calendar';
import type { CalendarDataset } from '@/lib/calendar-live';
import { dayLabel, localDayIso, writtenDay } from '@/lib/local-day';

/** How far ahead the chat reads the calendar: today and the next thirteen days. */
export const ASK_CALENDAR_DAYS = 14;
/** The most event lines the chat is given, so the free model's prompt stays small. */
export const ASK_CALENDAR_LINES = 8;

/** The block's opening words, one per state: the answer check reads which one the model was given. */
export const CALENDAR_HEAD = 'CALENDAR (Lyra\'s stored calendar';
export const CALENDAR_EMPTY = 'CALENDAR: Lyra\'s stored calendar';
export const CALENDAR_UNREAD = 'CALENDAR: Lyra could not read its stored calendar just now.';
const MINE_EMPTY = '- Your held and watched names: nothing on the calendar in this window.';
const askedEmpty = (symbol: string) => `- ${symbol}, asked about: nothing on the calendar in this window.`;
/** Capitals in an answer that are not a company. */
const NOT_A_NAME: ReadonlySet<string> = new Set(['I', 'US', 'ASX']);
/** Marks the asked company's next date when it falls after the window. */
const AFTER_WINDOW = ', after this window;';

type Group = 'mine' | 'scanned' | 'market';
const RANK: Record<Group, number> = { mine: 0, scanned: 1, market: 2 };
const GROUP_WORDS: Record<Group, string> = { mine: 'your name', scanned: 'a scanned name', market: 'market-wide' };
const KIND: Record<Exclude<EventType, 'ipo'>, string> = {
  earnings: 'earnings',
  product_launch: 'product launch',
  investor_day: 'investor day',
  conference: 'conference',
  macro: 'economic date',
  options_expiry: 'options expiry',
};

const DAY_MS = 86_400_000;

/** Whole calendar days between two YYYY-MM-DD days; both are dates, so no zone or clock shifts the answer. */
function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / DAY_MS);
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

const readDay = (iso: string | null | undefined): string | null => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? writtenDay(iso.slice(0, 10)) : null);
export { calendarReadWords };

const soon = (days: number): string => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

function sourceWords(event: CalendarEvent): string {
  if (!event.source) return "Lyra's stored calendar";
  return `${event.source.name}, read ${readDay(event.source.readAt) ?? 'on a day not recorded'}`;
}

interface Placed {
  event: CalendarEvent;
  kind: string;
  days: number;
  group: Group;
}

/**
 * The chat grounding block for dated events. Empty where only the sample set exists (no database), so
 * sample dates never reach the model.
 */
export function calendarGrounding(
  data: CalendarDataset | null | undefined,
  { now, zone, names, scanned, asked = [] }: { now: Date; zone?: string | null; names: string[]; scanned: string[]; asked?: readonly string[] },
): string {
  if (!data || data.source === 'sample') return '';
  if (data.unavailable) {
    return [CALENDAR_UNREAD, "Say the calendar couldn't be read, so you cannot say what is coming up; never say nothing is coming."].join('\n');
  }
  const today = localDayIso(now, zone);
  const last = addDays(today, ASK_CALENDAR_DAYS - 1);
  // Over New Year the block names the new year: without it "1 January 2027" is a figure the model was not given, and the answer is refused.
  const through = last.slice(0, 4) === today.slice(0, 4) ? dayLabel(last) : `${dayLabel(last)} ${last.slice(0, 4)}`;
  const mine = new Set(names);
  const scan = new Set(scanned);
  const about = asked.filter((symbol) => mine.has(symbol) || scan.has(symbol));
  const isAsked = ({ event }: Placed) => event.ticker !== null && about.includes(event.ticker);
  const coming = data.events
    .flatMap((event): Placed[] => {
      if (event.type === 'ipo') return [];
      const days = daysBetween(today, event.date);
      if (days < 0) return [];
      const group: Group | null = !event.ticker ? 'market' : mine.has(event.ticker) ? 'mine' : scan.has(event.ticker) ? 'scanned' : null;
      return group ? [{ event, kind: KIND[event.type], days, group }] : [];
    })
    .sort((a, b) => Number(isAsked(b)) - Number(isAsked(a)) || RANK[a.group] - RANK[b.group] || a.days - b.days || a.event.title.localeCompare(b.event.title));
  const placed = coming.filter(({ days }) => days < ASK_CALENDAR_DAYS);
  // A company asked about with no date in the window: its next one after it, or that the window holds none.
  const quiet = about.filter((symbol) => !placed.some(({ event }) => event.ticker === symbol));
  const later = new Map(quiet.flatMap((symbol) => {
    const next = coming.filter(({ event }) => event.ticker === symbol).sort((a, b) => a.days - b.days)[0];
    return next ? [[symbol, `- ${symbol} ${next.kind}: ${next.event.title} on ${dayLabel(next.event.date)} ${next.event.date.slice(0, 4)} (in ${next.days} days${AFTER_WINDOW} ${GROUP_WORDS[next.group]}; source: ${sourceWords(next.event)})`] as const] : [];
  }));

  if (placed.length === 0) {
    return [
      `${CALENDAR_EMPTY} was read just now and has nothing dated from today through ${through} for ${names.length > 0 ? 'your names, the scanned names' : 'the scanned names'} or the market.`,
      `You may say there is nothing on Lyra's calendar in the next ${ASK_CALENDAR_DAYS} days.`,
      ...(later.size > 0
        ? ['After those days, only the next date of the company asked about is given here, so never say nothing is coming:', ...later.values()]
        : ['It shows nothing later than that, so never say nothing is coming.']),
    ].join('\n');
  }

  const read = calendarReadWords(data.updatedAt, now, zone) ?? readDay(data.updatedAt);
  const shown = placed.slice(0, ASK_CALENDAR_LINES);
  const more = placed.length - shown.length;
  const others = names.length > 0 ? 'your held and watched names first, then scanned names' : 'scanned names first';
  return [
    `${CALENDAR_HEAD}, ${read ? `last read ${read}` : 'read time not recorded'}; the next ${ASK_CALENDAR_DAYS} days, today through ${through}, only; ${about.length > 0 ? `the company asked about first, then ${others.replace(' first', '')}` : others}, then market-wide dates; for dated events it comes before the hand-kept catalyst list, and when you use it say it is Lyra's calendar):`,
    ...quiet.map((symbol) => later.get(symbol) ?? askedEmpty(symbol)),
    ...(names.length > 0 && !placed.some(({ group }) => group === 'mine') ? [MINE_EMPTY] : []),
    ...shown.map(({ event, kind, days, group }) =>
      `- ${event.ticker ? `${event.ticker} ` : ''}${kind}: ${event.title} on ${dayLabel(event.date)} (${soon(days)}; ${GROUP_WORDS[group]}; source: ${sourceWords(event)})`),
    ...(more > 0 ? [`- ${more} more dated event${more === 1 ? '' : 's'} in this window ${more === 1 ? 'is' : 'are'} on the Calendar page.`] : []),
  ].join('\n');
}

const NAMES_THE_CALENDAR = /\bcalendar\b/i;
const NAMES_THE_WINDOW = new RegExp(String.raw`\b(?:${ASK_CALENDAR_DAYS}|fourteen)\s+days\b|\btwo\s+weeks\b|\bfortnight\b`, 'i');
const ABOUT_YOUR_NAMES = /\b(?:your|my)\b/i;

/**
 * For a sentence that says nothing is coming: null when the calendar in the context makes it true as said
 * (nothing on Lyra's calendar in the window, when it was read and holds nothing there), otherwise the true
 * sentence to put in its place. Undefined when the model was given no calendar, so the caller decides.
 */
export function calendarNothingComing(sentence: string, context: string): string | null | undefined {
  const scoped = NAMES_THE_CALENDAR.test(sentence) && NAMES_THE_WINDOW.test(sentence);
  if (context.includes(CALENDAR_UNREAD)) return 'Lyra could not read its calendar just now, so it cannot say what is coming up.';
  if (context.includes(CALENDAR_EMPTY)) {
    if (scoped) return null;
    return `Lyra's calendar has nothing dated in the next ${ASK_CALENDAR_DAYS} days${context.includes(AFTER_WINDOW) ? '' : ', and it cannot show what comes after that'}.`;
  }
  if (context.includes(CALENDAR_HEAD)) {
    if (scoped && ABOUT_YOUR_NAMES.test(sentence) && context.includes(MINE_EMPTY)) return null;
    // "Nothing for NVDA on Lyra's calendar in the next 14 days" is true when the block says so of NVDA, and of every other name in it.
    const said: readonly string[] = (sentence.match(/\b[A-Z][A-Z0-9.]*\b/g) ?? []).filter((word) => !NOT_A_NAME.has(word));
    const quiet = (symbol: string) => context.includes(askedEmpty(symbol))
      || context.split('\n').some((line) => line.startsWith(`- ${symbol} `) && line.includes(AFTER_WINDOW));
    if (scoped && said.length > 0 && said.every(quiet)) return null;
    return `Lyra's calendar does show dated events in the next ${ASK_CALENDAR_DAYS} days.`;
  }
  return undefined;
}

/** The heading's read time and the titles of the dated events under it, as the block gave them to the model. */
/**
 * Does a sentence about the calendar being read give this clock time, whole? "9:10am", "9:10 am" or "9:10 a.m." for a
 * read at 9:10am; for an 8am read, "8am" or "8:00am", never the "8am" inside "10:18am", and never an event held at 8am.
 */
function saysReadTime(text: string, clock: string): boolean {
  const parts = /^(\d{1,2})(?::(\d{2}))?(am|pm)$/.exec(clock);
  if (!parts) return false;
  const [, hour, minutes, half] = parts;
  const time = new RegExp(String.raw`(?<![\d:.])${hour}${minutes ? `:${minutes}` : '(?::00)?'}\s?${half![0]}\.?m\b\.?`, 'i');
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z])|\n+/)
    .some((sentence) => /\bcalendar\b/i.test(sentence) && /\b(?:read|updated|refreshed|checked)\b/i.test(sentence) && time.test(sentence));
}

function calendarShown(context: string): { read: string; titles: string[] } | null {
  const start = context.indexOf(CALENDAR_HEAD);
  if (start < 0) return null;
  const read = /^[^\n]*?, last read ([^;]+);/.exec(context.slice(start))?.[1];
  if (!read) return null;
  const titles: string[] = [];
  for (const line of context.slice(start).split('\n').slice(1)) {
    if (!line.startsWith('- ')) break;
    const title = /^- (?:[A-Z0-9.^]+ )?[a-z ]+: (.+?) on [A-Z][a-z]{2} \d/.exec(line)?.[1];
    if (title) titles.push(title);
  }
  return { read, titles };
}

/**
 * An answer from Lyra's calendar says when it was read: when it names a dated event from the block without that
 * time, code adds one line ("Lyra's calendar was last read 9:10am today."). A sentence about the calendar with no
 * event in it (nothing in the window for your names) is left as it is.
 */
export function calendarReadNote(text: string, context: string): { text: string; noted: boolean } {
  const shown = calendarShown(context);
  if (!shown) return { text, noted: false };
  const lower = text.toLowerCase();
  const uses = shown.titles.some((title) => lower.includes(title.toLowerCase()));
  if (!uses || saysReadTime(text, shown.read.split(' ')[0]!)) return { text, noted: false };
  return { text: `${text}\n\nLyra's calendar was last read ${shown.read}.`, noted: true };
}
