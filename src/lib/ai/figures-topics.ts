/**
 * What Lyra can say with no model about something that is not a company: the market, the calendar, the radar, small
 * companies, what a term means. Ask suggests these questions itself, and with no model each got the same count of the
 * scan, or the reader's own holdings. The words are composed here from what the matching page already holds, and each
 * answer links that page. What cannot be answered is said to be so, never filled with another subject's figures.
 */
import { asksHowBookWent } from '@/lib/ai/answer-pictures';
import type { CalendarDataset } from '@/lib/calendar-live';
import type { CloseSetups } from '@/lib/updates/solo-read';
import { calendarReadWords } from '@/lib/calendar';
import { EDUCATION_MODULES, getModuleHref, type EducationModule } from '@/lib/education';
import { dayLabel, localDayIso } from '@/lib/local-day';
import { ASX_MARKET_CALENDAR_END, closeOf, clockOn, US_MARKET_CALENDAR_END, type Exchange } from '@/lib/market-calendar';
import { lastOpening } from '@/lib/trading/trade-splits';
import { sessionLabel } from '@/lib/updates/view';

export type FiguresTopic = 'market' | 'calendar' | 'radar' | 'small' | 'watchlist' | 'hours' | 'term' | 'day' | 'plan' | 'levels' | EducationModule;

/** What is printed, and the page it came from. */
export interface TopicAnswer {
  lines: string[];
  link: { href: string; label: string };
}

const MEANING = /^\s*(?:what(?:'s|\u2019s| is| are| does)|explain|define)\s+(?:an? |the )?(.+?)(?:\s+(?:mean|stand for))?\s*[?.!]*\s*$/i;
const OWN = /\b(?:my|mine|portfolio|holdings?|book)\b/i;

/** The names a lesson goes by: "RSI (Relative Strength Index)" is "rsi" and "relative strength index", "P/E Ratio" is also "p/e". */
const LESSONS = new Map(EDUCATION_MODULES.flatMap((lesson) =>
  lesson.title.toLowerCase().split(/[()]/).map((name) => name.trim()).filter(Boolean)
    .flatMap((name) => [name, name.replace(/ (?:ratio|multiple)$/, '')]).map((name) => [name, lesson] as const)));

/** "What is a bear market?" asks what the words mean, not how the market went. */
const TERM = /^\s*(?:what(?:'s|\u2019s| is) an? (?!good\b|best\b)[\w/&-]+(?: [\w/&-]+){0,2}|what are small[- ](?:caps?|companies)|what does (?!(?:it|this|that|they|these|those)\b).+ mean)\s*[?.!]*\s*$/i;
const HOURS = /^\s*(?:(?:and|so)\s+)?(?:is|are|will|(?:when|what time) (?:is|are|will|do|does))\b.*\b(?:markets?|asx|nyse|nasdaq|wall street|stock exchange)\b.*\b(?:opens?|shut|closed?|closes)\b/i;
/** "Will the market close higher?" is about the move, not the clock. */
const A_MOVE = /\b(?:higher|lower|up|down|flat|above|below|near|green|red|stronger|weaker)\b/i;
const ANOTHER_DAY = /\b(?:tomorrow|yesterday|weekend|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|day after|next week|holidays?|christmas|boxing day|new year|easter|thanksgiving|(?:australia|anzac|independence|labou?r|memorial|presidents) day|january|february|march|april|june|july|august|september|october|november|december|in may|may \d|\d+ may)\b/i;

/** "Is any holding past its stop or target?". A target alone may be the goal, so it needs a holding beside it. */
const PLAN = /^\s*(?:is|are|which|what|any|do|does|did|has|have|show)\b(?=.*\b(?:past|at|above|below|near|close|closest|closer|hit|reached|under|over|through|crossed|beyond|inside|no|without)\b)(?=.*\b(?:my|holdings?|positions?|portfolio)\b)(?:.*\bstops?\b(?! (?:at|in|on|for)\b)|(?=.*\b(?:holdings?|positions?|stocks?|shares)\b).*\btargets?\b)/i;
/** "What moved my portfolio today?" and "Why is my portfolio down?": one day, the whole book. */
const MOVED = /\bmoved\b|\bwhy\b/i;

/** What a question that names no company is about, or null when it is none of these. */
export function askedTopic(question: string): FiguresTopic | null {
  const lesson = LESSONS.get(MEANING.exec(question)?.[1]?.toLowerCase() ?? '');
  if (lesson) return lesson;
  if (/\bcalendar\b/i.test(question)) return 'calendar';
  if (/\bmy watchlist\b/i.test(question)) return /\b(?:levels?|targets?)\b/i.test(question) ? 'levels' : 'watchlist';
  if (PLAN.test(question)) return 'plan';
  if (OWN.test(question)) return asksHowBookWent(question) && MOVED.test(question) ? 'day' : null;
  if (HOURS.test(question) && !A_MOVE.test(question)) return 'hours';
  if (TERM.test(question)) return 'term';
  if (/\bsmall[- ](?:caps?|compan(?:y|ies))\b/i.test(question)) return 'small';
  if (/\bradar\b/i.test(question)) return 'radar';
  return /\bmarkets?\b(?! cap)/i.test(question) ? 'market' : null;
}

const WEEK = 7;
const MOST_EVENTS = 5;

/** The next seven days on the stored calendar, the reader's own names first when there is not room for all. */
export function calendarAnswer(calendar: CalendarDataset, { now, zone, own, scanned }: { now: Date; zone: string; own: readonly string[]; scanned: readonly string[] }): TopicAnswer {
  const link = { href: '/calendar', label: 'Open the calendar' };
  if (calendar.source === 'sample') return { lines: ['- This copy of Lyra has no live calendar to read.'], link };
  if (calendar.unavailable) return { lines: ['- The calendar could not be read just now, so nothing can be said about what is coming.'], link };
  const today = localDayIso(now, zone);
  const last = new Date(Date.parse(`${today}T00:00:00Z`) + (WEEK - 1) * 86_400_000).toISOString().slice(0, 10);
  const mine = new Set(own.map((symbol) => symbol.toUpperCase()));
  const scan = new Set(scanned);
  const rank = (ticker: string | null) => (ticker === null ? 1 : mine.has(ticker) ? 0 : 2);
  const coming = calendar.events
    .filter(({ type, date, ticker }) => type !== 'ipo' && date >= today && date <= last && (ticker === null || mine.has(ticker) || scan.has(ticker)))
    .sort((a, b) => rank(a.ticker) - rank(b.ticker) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  const read = calendarReadWords(calendar.updatedAt, now, zone);
  const from = `Lyra's calendar, ${read ? `last read ${read}` : 'the time it was read not recorded'}.`;
  if (coming.length === 0) return { lines: [`- Nothing is on it from today to ${dayLabel(last)} for the market${mine.size > 0 ? ', your names' : ''} or the names Lyra scans.`, from], link };
  const shown = coming.slice(0, MOST_EVENTS).sort((a, b) => a.date.localeCompare(b.date));
  const more = coming.length - shown.length;
  return {
    lines: [
      ...shown.map(({ date, ticker, title }) => `- ${dayLabel(date)}: ${title}${ticker && !title.includes(ticker) ? ` (${ticker})` : ''}`),
      ...(more > 0 ? [`- ${more} more by ${dayLabel(last)}.`] : []),
      from,
    ],
    link,
  };
}

/** Solo's market answer: the counts of its last close, as Updates shows them. `figures` is null where no close could be read. */
export function closeAnswer(close: CloseSetups | null, topic: 'market' | 'radar'): TopicAnswer | null {
  const block = close?.figures?.find(({ title }) => title === (topic === 'market' ? 'The session' : 'Setups at the close'));
  const lines = topic === 'market' ? block?.lines : block?.lines.filter((line) => /^(?:New this session|No longer strong)/.test(line));
  if (!close || !lines?.length) return null;
  return { lines: [...lines.map((line) => `- ${line}`), `The names Lyra lists, at the US close of ${sessionLabel(close.session)}.`], link: { href: '/updates', label: 'Open Updates' } };
}

const EXCHANGES: ReadonlyArray<[Exchange, name: string, knownTo: string]> = [['US', 'New York', US_MARKET_CALENDAR_END], ['ASX', 'The ASX', ASX_MARKET_CALENDAR_END]];

/** Whether each exchange is trading now, and when that changes, on the reader's clock. From the exchanges' own lists of closed and short days. */
export function hoursAnswer(now: Date, zone: string, place: string, question = ''): TopicAnswer {
  // "This Friday", asked on a Friday, is today.
  const today = now.toLocaleDateString('en-AU', { timeZone: zone, weekday: 'long' });
  const anotherDay = ANOTHER_DAY.test(question.replace(new RegExp(`(?<!next )\\b${today}\\b`, 'gi'), ''));
  const when = (at: Date) => `${at.toLocaleTimeString('en-AU', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase()} ${dayLabel(localDayIso(at, zone))}`;
  const lines = EXCHANGES.map(([exchange, name, knownTo]) => {
    const closes = closeOf(clockOn(new Date(lastOpening(now, exchange)), exchange).date, exchange);
    if (closes > now) return `- ${name} is open until ${when(closes)}.`;
    const next = Array.from({ length: 10 }, (_, day) => lastOpening(new Date(now.getTime() + (day + 1) * 86_400_000), exchange)).find((at) => at > now.getTime());
    // Past the end of the list a holiday would be taken for a trading day.
    return next === undefined || clockOn(new Date(next), exchange).date > knownTo ? `- ${name} is shut, and its next opening is not known here.` : `- ${name} is shut until ${when(new Date(next))}.`;
  });
  return { lines: [...(anotherDay ? ['- This is how they stand now, not on the day you asked about.'] : []), ...lines, `Times are ${place} time.`], link: { href: '/calendar', label: 'Open the calendar' } };
}

export const NO_LESSON: TopicAnswer = { lines: ['- There is no lesson on that here, and explaining it needs a model.'], link: { href: '/education', label: 'Open Learn' } };

export const NO_MARKET: TopicAnswer = { lines: ['- There is no live market read here right now.'], link: { href: '/updates', label: 'Open Updates' } };

export const SMALL_COMPANIES: TopicAnswer = {
  lines: ['- Choosing among small companies needs a model, so none is named here.', "Lyra's research on each is on their own page."],
  link: { href: '/small-caps', label: 'Open Small companies' },
};

export const NONE_WATCHED: TopicAnswer = { lines: ['- No name on a watchlist Lyra can read here has live figures right now.'], link: { href: '/watchlist', label: 'Open your watchlist' } };

export function lessonAnswer(lesson: EducationModule): TopicAnswer {
  return { lines: [`${lesson.title}:`, `- ${lesson.plain}`], link: { href: getModuleHref(lesson.id), label: 'Open the lesson' } };
}
