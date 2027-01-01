/**
 * How much of a session's news each theme has, and how that compares with its last 20 like sessions.
 *
 * Two steps, because stories are kept for ten days and twenty sessions are longer than that. `countSession` turns one
 * session's stories into a few numbers that can be kept. `themeShares` compares one session's numbers with earlier ones.
 * `theme-days.ts` saves the first once a session, and /story draws both (market-story/server-news-share.ts). Nothing here reads or saves anything.
 *
 * A share is of stories, never of money or price. It says what was written about, not what it was worth.
 */
import { isTradingDayOn, nyParts, US_MARKET_CALENDAR_END, US_MARKET_CALENDAR_START, US_MARKET_HALF_DAYS } from '@/lib/market-calendar';
import { reportAddress } from '@/lib/market-story/distinct-reports';
import { countedOnce } from '@/lib/news/story-days';
import { companyOf } from '@/lib/one-company';
import { WORLD_INSTRUMENTS, WORLD_THEMES } from '@/lib/world/instruments';

/** How many earlier sessions a share is compared with. */
export const LIKE_SESSIONS = 20;
const DAY_MS = 86_400_000;

/** The words that put a story in a theme. A story none of them fits goes by the companies it names. */
const THEME_WORDS: ReadonlyArray<readonly [string, RegExp]> = [
  ['ai', /\b(?:AI|artificial intelligence|large language models?)\b/i],
  // Not blue chips, chips to eat or bet with, or "chip away" and "chip in US$5 million".
  ['chips', /\b(?:(?<!\b(?:blue|potato|corn|tortilla|chocolate|poker|casino|bargaining|wood)[- ])(?:chips\b(?! away\b)|chip\b(?! away\b| in [a-z]{0,2}\$))|chipmakers?\b|semiconductors?\b)/i],
  ['robotics', /\b(?:robotics?|robots?|humanoids?)\b/i],
  ['quantum', /\bquantum\b/i],
  ['cybersecurity', /\bcyber[- ]?(?:security|attacks?)\b/i],
];
const THEMES: ReadonlySet<string> = new Set(THEME_WORDS.map(([theme]) => theme));
const COMPANY_THEMES: ReadonlyMap<string, readonly string[]> = new Map(WORLD_INSTRUMENTS
  .filter(({ kind }) => kind === 'stock')
  .map(({ symbol, themes }) => [symbol, (themes ?? []).filter((theme) => THEMES.has(theme))]));

export const UNCLASSIFIED = 'unclassified';
export const themeLabel = (theme: string): string => (theme === UNCLASSIFIED ? 'Unclassified' : WORLD_THEMES[theme] ?? theme);

export interface ThemeStory {
  headline: string;
  /** The outlet that ran it. */
  source: string;
  url?: string | null;
  /** ISO, with its zone. */
  published_at: string;
  symbols: readonly string[];
}

export interface SessionClock {
  /** The New York trading day. */
  session: string;
  /**
   * Minutes after midnight in New York that stories are counted to. Only sessions counted to the same minute are compared,
   * so whatever keeps the counts has to count at a fixed time, such as the close.
   */
  minutes: number;
}

/** The session to count now. After the close, and on a day the market is shut, it is the last session, to its close. */
export function sessionClock(now: Date): SessionClock | null {
  const { date, minutes } = nyParts(now);
  if (date < US_MARKET_CALENDAR_START || date > US_MARKET_CALENDAR_END) return null;
  if (isTradingDayOn(date, 'US')) return { session: date, minutes: Math.min(minutes, closeOf(date)) };
  const session = sessionsBefore(date, 1, () => true)[0];
  return session ? { session, minutes: closeOf(session) } : null;
}

const closeOf = (session: string): number => (US_MARKET_HALF_DAYS.has(session) ? 13 : 16) * 60;

/** The sessions before a day, newest first. Fewer than asked for when the calendar starts first. */
function sessionsBefore(date: string, count: number, fits: (session: string) => boolean): string[] {
  const found: string[] = [];
  for (let at = Date.parse(`${date}T12:00:00Z`) - DAY_MS; found.length < count; at -= DAY_MS) {
    const day = new Date(at).toISOString().slice(0, 10);
    if (day < US_MARKET_CALENDAR_START) break;
    if (isTradingDayOn(day, 'US') && fits(day)) found.push(day);
  }
  return found;
}

/** The 20 sessions before this one of the same length: a day that closes early is never compared with a full one. */
export const likeSessions = (session: string): string[] =>
  sessionsBefore(session, LIKE_SESSIONS, (day) => US_MARKET_HALF_DAYS.has(day) === US_MARKET_HALF_DAYS.has(session));

/** Every theme a story is in, or Unclassified. The headline's own words come first. */
export function themesOf({ headline, symbols }: Pick<ThemeStory, 'headline' | 'symbols'>): string[] {
  const named = THEME_WORDS.flatMap(([theme, words]) => (words.test(headline) ? [theme] : []));
  const themes = named.length ? named : [...new Set(symbols.flatMap((symbol) => COMPANY_THEMES.get(companyOf(symbol)) ?? []))];
  return themes.length ? themes : [UNCLASSIFIED];
}

export interface ThemeCount {
  /** Stories, with one that is in two themes counted as half in each. */
  weight: number;
  /** Stories in the theme, each as one. */
  stories: number;
  /** The company most of those stories name, when it is in more than half of them: then the share is about that company. */
  mostlyOne: { symbol: string; stories: number } | null;
}

export interface SessionCount extends SessionClock {
  /** False when the feed was cut short, or a story had no time that could be read: the counts are then only of what came. */
  complete: boolean;
  stories: number;
  themes: Record<string, ThemeCount>;
}

/**
 * One session's stories, counted by theme. A headline several outlets ran within six hours is one story. A story from
 * another day, or from after the clock, is not this session's. Copies are found by `countedOnce`, the rule the saved counts use.
 */
export function countSession(stories: readonly ThemeStory[], clock: SessionClock, feedComplete: boolean): SessionCount {
  let complete = feedComplete;
  const sent = new Map<string, ThemeStory>();
  for (const story of stories) {
    if (!/(?:Z|[+-]\d\d:?\d\d)$/i.test(story.published_at) || !Number.isFinite(Date.parse(story.published_at))) {
      complete = false;
      continue;
    }
    const { date, minutes } = nyParts(new Date(story.published_at));
    if (date !== clock.session || minutes > clock.minutes) continue;
    // One outlet's story, stored once for each company it was fetched for, is one story about all of them.
    const key = JSON.stringify([story.headline.trim(), story.source.trim(), reportAddress(story.url)?.href ?? story.published_at]);
    const same = sent.get(key);
    sent.set(key, { ...story, symbols: [...new Set([...(same?.symbols ?? []), ...story.symbols])] });
  }
  const companiesOf = new Map([...sent.values()].map((story) => [story, new Set(story.symbols)]));
  // A copy is dropped, and the companies it was fetched for are kept on the story counted in its place.
  const counted = countedOnce([...sent.values()], (copy, kept) => copy.symbols.forEach((symbol) => companiesOf.get(kept)?.add(symbol)))
    .map((story) => ({ ...story, symbols: [...companiesOf.get(story)!] }));

  const inTheme = new Map<string, { weight: number; companies: string[][] }>();
  for (const story of counted) {
    const themes = themesOf(story);
    const companies = [...new Set(story.symbols.map(companyOf))];
    for (const theme of themes) {
      const row = inTheme.get(theme) ?? { weight: 0, companies: [] };
      row.weight += 1 / themes.length;
      row.companies.push(companies);
      inTheme.set(theme, row);
    }
  }
  const themes = Object.fromEntries([...inTheme].map(([theme, { weight, companies }]) =>
    [theme, { weight, stories: companies.length, mostlyOne: mostNamed(companies) }]));
  return { ...clock, complete, stories: counted.length, themes };
}

function mostNamed(stories: readonly string[][]): ThemeCount['mostlyOne'] {
  const named = new Map<string, number>();
  for (const symbol of stories.flat()) named.set(symbol, (named.get(symbol) ?? 0) + 1);
  const [first] = [...named].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return first && first[1] > stories.length / 2 ? { symbol: first[0], stories: first[1] } : null;
}

export interface ThemeShare {
  theme: string;
  /** Percent of the session's stories. Every share of a session adds to 100 before rounding. */
  share: number;
  /** The theme's average share over its last 20 like sessions, and today's less that. Null when it is withheld. */
  usual: number | null;
  change: number | null;
  stories: number;
  mostlyOne: ThemeCount['mostlyOne'];
}

/**
 * Why no change is given: this read was cut short, there was no news to share out, or fewer than 20
 * like sessions were counted whole at the same time of day. A session with no story has no shares, so it is one missing.
 */
export type Withheld = 'read-cut-short' | 'no-stories' | 'too-few-sessions';

/** Each theme's share of a session's stories, most first, against the sessions counted before it. */
export function themeShares(today: SessionCount, earlier: readonly SessionCount[]): { shares: ThemeShare[]; compared: number; withheld: Withheld | null } {
  const bySession = new Map(earlier.map((count) => [count.session, count]));
  const like = likeSessions(today.session).flatMap((session) => {
    const count = bySession.get(session);
    return count && count.complete && count.minutes === today.minutes && count.stories > 0 ? [count] : [];
  });
  const withheld: Withheld | null = !today.complete ? 'read-cut-short' : today.stories === 0 ? 'no-stories' : like.length < LIKE_SESSIONS ? 'too-few-sessions' : null;
  if (today.stories === 0) return { shares: [], compared: like.length, withheld };

  const shareOf = (count: SessionCount, theme: string) => ((count.themes[theme]?.weight ?? 0) * 100) / count.stories;
  // A theme with no story today still has a change to tell, when it usually has some.
  const themes = new Set([...Object.keys(today.themes), ...(withheld ? [] : like.flatMap((count) => Object.keys(count.themes)))]);
  const shares = [...themes].map((theme): ThemeShare => {
    const share = shareOf(today, theme);
    const usual = withheld ? null : like.reduce((sum, count) => sum + shareOf(count, theme), 0) / like.length;
    return { theme, share, usual, change: usual === null ? null : share - usual, stories: today.themes[theme]?.stories ?? 0, mostlyOne: today.themes[theme]?.mostlyOne ?? null };
  }).sort((a, b) => b.share - a.share || themeLabel(a.theme).localeCompare(themeLabel(b.theme)));
  return { shares, compared: like.length, withheld };
}
