import { BookOpen, CalendarDays, Crosshair, FlaskConical, GraduationCap, ListChecks, Newspaper, Radar, Rocket, Star, Target, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';

export interface Starter {
  q: string;
  icon: LucideIcon;
  group: 'desk' | 'discover' | 'research' | 'practice' | 'learn';
}

const MARKET: Starter = { q: 'What moved the market today?', icon: Newspaper, group: 'research' };
const CALENDAR: Starter = { q: 'What is on the calendar this week?', icon: CalendarDays, group: 'research' };
const WATCHLIST: Starter = { q: 'What changed on my watchlist?', icon: Star, group: 'practice' };
const RADAR: Starter = { q: 'What is new on the radar today?', icon: Radar, group: 'discover' };
/** Ask is given each holding's part of the day's move, the sum Portfolio's own card draws, and draws it under the answer. */
const PORTFOLIO_DAY: Starter = { q: 'What moved my portfolio today?', icon: Wallet, group: 'desk' };
/** Ask is given each holding's stop and target, and whether its price is past either. Only for a reader who has one written. */
const PAST_PLAN: Starter = { q: 'Is any holding past its stop or target?', icon: Target, group: 'desk' };
/** Ask is given how far each watched name is from its level. */
const NEAR_LEVEL: Starter = { q: 'Which names on my watchlist are closest to their level?', icon: Crosshair, group: 'practice' };

/** What Ask can read for this reader: a watched name, and a saved holding of an account's own. */
export interface StarterReader {
  watches: boolean;
  holds?: boolean;
  /** One of those holdings has a stop or a target written. Not known is not yes: the question has no answer without one. */
  plans?: boolean;
}

/**
 * Three questions to start from, by what Ask can read for this reader: their portfolio's day when they hold something,
 * their watchlist when they watch something, and otherwise the market, the calendar and the radar. None is about the score.
 */
export function starterQuestions({ watches, holds = false }: StarterReader): Starter[] {
  if (holds) return watches ? [PORTFOLIO_DAY, WATCHLIST, MARKET] : [PORTFOLIO_DAY, MARKET, CALENDAR];
  return watches ? [WATCHLIST, CALENDAR, MARKET] : [MARKET, CALENDAR, RADAR];
}

/**
 * The five on the Ask page (ask-page-v3.html, 1 and 2). "What moved my portfolio today?" is third, as drawn, for a reader
 * with a holding; the radar question stands there for one with none.
 */
export function pageStarters({ watches, holds = false }: StarterReader): Starter[] {
  const small: Starter = { q: 'What small companies stand out today?', icon: Rocket, group: 'discover' };
  if (watches) return [small, WATCHLIST, holds ? PORTFOLIO_DAY : RADAR, MARKET, CALENDAR];
  return holds ? [small, PORTFOLIO_DAY, MARKET, CALENDAR, RADAR] : [small, MARKET, CALENDAR, RADAR, { q: 'What does RSI mean?', icon: GraduationCap, group: 'learn' }];
}

/** What a page of the reader's own leads with. Only what Ask is given the answer to, so only for an account's own book and list. */
function ofThePage(at: string | null | undefined, { watches, holds = false, plans = false }: StarterReader): Starter[] {
  const on = (page: string) => at === page || at?.startsWith(`${page}/`) === true || at?.startsWith(`${page}?`) === true;
  if (on('/portfolio')) return holds ? [PORTFOLIO_DAY, ...(plans ? [PAST_PLAN] : [])] : [];
  if (on('/watchlist')) return watches ? [NEAR_LEVEL, WATCHLIST] : [];
  return [];
}

/**
 * The usual questions, led by the ones about the page Ask was opened from: Portfolio or Watchlist. As many as before,
 * and none twice. `at` is that page's address, or null. For a signed-in reader only: a list kept on the device is not
 * given to Ask with these figures.
 */
export function startersFor(at: string | null | undefined, usual: Starter[], reader: StarterReader): Starter[] {
  const first = ofThePage(at, reader);
  return [...first, ...usual.filter(({ q }) => !first.some((starter) => starter.q === q))].slice(0, usual.length);
}

/**
 * Once the day's free answers are gone (21): only what Lyra answers with figures and no AI, a stock the scan has or what
 * the reader holds. With no such stock known, none is named.
 */
export function figureStarters({ symbol, holds }: { symbol: string | null; holds: boolean }): Starter[] {
  return [
    ...(symbol ? [{ q: `How is ${symbol} doing?`, icon: TrendingUp, group: 'discover' as const }] : []),
    ...(holds ? [{ q: 'How are my holdings doing?', icon: Wallet, group: 'desk' as const }] : []),
  ];
}

/**
 * The four ways in where Ask was opened from Learn (learn-ai-v3.html, frame 1). `holds` is a reader whose holdings Lyra
 * may read: with none to read, the first is not offered.
 */
export function learnStarters({ holds }: { holds: boolean }): Starter[] {
  return [
    ...(holds ? [{ q: 'Explain a lesson with my holdings', icon: BookOpen, group: 'learn' as const }] : []),
    { q: 'Quiz me on what I have learned', icon: ListChecks, group: 'learn' },
    { q: 'What should I learn next?', icon: GraduationCap, group: 'learn' },
    { q: 'Trial an idea with pretend money', icon: FlaskConical, group: 'practice' },
  ];
}
