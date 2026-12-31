/**
 * A question put to every company Lyra scans, answered by code from the nine stored factors (research/factors.ts)
 * and their weighting for a view (research/rank.ts). No model is asked, so no figure can be made up and no wording
 * can drift into advice. Every answer says how much of the weight was measured, which factors were not and why,
 * and that the weights are untested: it is a place among the scanned companies, never a forecast.
 *
 * Two questions are taken. "Rank the companies over three years" gets the leading names of that view, or of all
 * three when none is named. "Where does Micron rank?" gets that company's place in each view and what is behind it,
 * each figure with its source and its source's own day.
 *
 * Narrow on purpose: a question missed goes where it went before. One taken by mistake would answer something else.
 */
import { askedNames } from '@/lib/ai/asked-names';
import { writtenDay } from '@/lib/local-day';
import { FACTORS, type CompanyFactors, type Factor, type FactorReading, type MissingReason } from '@/lib/research/factors';
import { rank, type Ranked } from '@/lib/research/rank';
import type { SignalRow } from '@/types/scanner';

export type RankHorizon = Parameters<typeof rank>[1];
export const RANK_HORIZONS: readonly RankHorizon[] = ['recovery', 'six-month', 'three-year'];

export interface RankingAsk {
  /** The view asked for. With none named, all three are given. */
  horizon: RankHorizon | null;
  /** The scanned companies the question names. Empty for a question about all of them. */
  symbols: string[];
}

export interface RankedReply {
  text: string;
  suggestions: string[];
}

type Named = Pick<SignalRow, 'symbol' | 'companyName'>;

/** A company's place takes ten lines or more, so two is a full answer. */
const MOST_COMPANIES = 2;
/** The names listed for one view, and for each view when all three are given. */
const MOST_LISTED = 5;
const MOST_LISTED_EACH = 3;

const RANKS = /\brank(?:s|ed|ing|ings)?\b/i;
const ASSESSES = /\bassess(?:es|ed|ment|ments)?\b/i;
const STANDS_OUT = /\b(?:top|best|strongest|highest|leading)\b/i;
const COMPANIES = /\b(?:compan(?:y|ies)|stocks?|shares|names|businesses)\b/i;
const ALL_OF_THEM = /\b(?:whole|entire|full) (?:database|universe|scan|list)\b|\bevery (?:company|stock|name)\b|\ball (?:of )?(?:the |your |lyra['\u2019]s )?(?:companies|stocks|names)\b/i;
/** Another list, one of the scan's own readings, or the reader's own book: those go where they went before. */
const ANOTHER_SUBJECT = new RegExp(
  [
    String.raw`\b(?:my|our|peers?|rivals?|competitors?|themes?|sectors?|industr(?:y|ies)|funds?|etfs?|countr(?:y|ies)|commodit(?:y|ies)|listings?|ipos?)\b`,
    String.raw`\b(?:rsi|macd|sma|moving averages?|volume|market cap)\b`,
    String.raw`\bby (?:score|price|move|gain|loss|size|sales|revenue)\b`,
    String.raw`\b(?:top|best|highest)[\s-]scor(?:e|es|ed|ing)\b`,
  ].join('|'),
  'i',
);
/** How the ranking is made is a question for the guides. */
const HOW_IT_WORKS = /\bhow\b.{0,40}\b(?:work|works|worked out|made|calculated|decided)\b/i;

const VIEW_SAID: readonly [RankHorizon, RegExp][] = [
  ['three-year', /\b(?:(?:three|3)[\s-]?(?:years?|yrs?)|long[\s-]?(?:term|run)|longer[\s-]term|years)\b/i],
  ['six-month', /\b(?:(?:six|6)[\s-]?(?:months?|mths?)|half a year|medium[\s-]?term|mid[\s-]?term|months)\b/i],
  ['recovery', /\b(?:recover(?:y|ing)|rebound|bounce|short[\s-]?term|near[\s-]?term|weeks)\b/i],
];

/** A cheap first look, before the scan is read for its names. */
export function mayAskForRanking(question: string): boolean {
  return (RANKS.test(question) || ASSESSES.test(question) || STANDS_OUT.test(question)) && !ANOTHER_SUBJECT.test(question) && !HOW_IT_WORKS.test(question);
}

/** What the question asks of the ranking, or null when it asks something else. `scanned` is the scan's own rows. */
export function rankingAsk(question: string, scanned: readonly Named[]): RankingAsk | null {
  const asked = question.replace(/\s+/g, ' ').trim();
  if (!mayAskForRanking(asked)) return null;
  const horizon = VIEW_SAID.find(([, said]) => said.test(asked))?.[0] ?? null;
  const symbols = askedNames(scanned, asked, null).slice(0, MOST_COMPANIES);
  if (RANKS.test(asked)) return { horizon, symbols };
  // "Assess Micron" is about one company. With no name it could be about anything.
  if (ASSESSES.test(asked)) return symbols.length > 0 ? { horizon, symbols } : null;
  // "The strongest companies for the long term": a list, and only when it says how long or says all of them.
  return symbols.length === 0 && COMPANIES.test(asked) && (horizon !== null || ALL_OF_THEM.test(asked)) ? { horizon, symbols } : null;
}

const VIEW: Record<RankHorizon, string> = { recovery: 'Recovery view', 'six-month': 'Six-month view', 'three-year': 'Three-year view' };
const VIEW_ASKED: Record<RankHorizon, string> = { recovery: 'for a recovery', 'six-month': 'over six months', 'three-year': 'over three years' };

const FACTOR_WORDS: Record<Factor, string> = {
  technical: 'Recovery score',
  financial: 'Sales growth and margin',
  funds: 'Fund filings',
  insiders: 'Insider trades',
  awards: 'Federal contracts',
  chain: 'Supply chain neighbours',
  theme: 'Theme neighbours',
  news: 'Headline tone',
  downside: 'Deepest fall in a year',
};

const WHY_MISSING: Record<MissingReason, string> = {
  'not-read': 'Lyra could not read it just now',
  'not-collected': 'Lyra holds no figure for it, or too few companies have one to compare',
  'too-old': 'the newest figure is too old to count',
  'not-applicable': 'it does not fit this company',
};

const has = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
/** A figure as written: at most `places` decimals, and never "-0". */
const figure = (n: number, places = 1): string => String(Number(n.toFixed(places)) || 0);
const dollars = (n: number): string => `US$${Math.round(n).toLocaleString('en-US')}`;
const lower = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);
const list = (parts: readonly string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '');
const day = (asOf: string): string => writtenDay(asOf.slice(0, 10));

/** The figures behind one factor, in words. Null when the reading does not carry them. */
const BEHIND: Record<Factor, (f: Record<string, number>) => string | null> = {
  technical: (f) => (has(f.score) ? `a score of ${figure(f.score)}` : null),
  financial: (f) => (has(f.salesGrowthPct) && has(f.operatingMarginPct) ? `sales growth of ${figure(f.salesGrowthPct)}% and an operating margin of ${figure(f.operatingMarginPct)}%` : null),
  funds: (f) => (has(f.netFunds) && has(f.fundsNaming) ? `tracked funds adding less those cutting came to ${figure(f.netFunds, 0)}, among ${figure(f.fundsNaming, 0)} that name it` : null),
  insiders: (f) => (has(f.boughtUsd) && has(f.soldUsd) ? `insider purchases of ${dollars(f.boughtUsd)} and sales outside a plan of ${dollars(f.soldUsd)}` : null),
  awards: (f) => (has(f.awardsUsd) && has(f.shareOfValuePct) ? `federal contracts of ${dollars(f.awardsUsd)} over two years, ${figure(f.shareOfValuePct, 2)}% of its market value` : null),
  chain: (f) => (has(f.othersMovedPct) ? `the other companies on its links moved ${figure(f.othersMovedPct)}%` : null),
  theme: (f) => (has(f.othersMovedPct) ? `the other companies in its themes moved ${figure(f.othersMovedPct)}%` : null),
  news: (f) => (has(f.averageTone) && has(f.headlines) ? `an average tone of ${figure(f.averageTone, 2)} over ${figure(f.headlines, 0)} headlines` : null),
  downside: (f) => (has(f.deepestFallPct) ? `a deepest fall of ${figure(Math.abs(f.deepestFallPct))}% from a high` : null),
};

/** The share of a view's weight one factor carries, read from rank.ts itself so the two can never disagree. */
function weightOf(horizon: RankHorizon, index: number): number {
  return rank([{ symbol: '', factors: FACTORS.map((_, i) => (i === index ? 0 : null)) }], horizon)[0]?.coverage ?? 0;
}
const wholeWeight = (horizon: RankHorizon): number => FACTORS.reduce((sum, _, i) => sum + weightOf(horizon, i), 0);
/** Not a type guard: said of a reading that is one, its other branch would have no type left. */
const measured = (reading: FactorReading | undefined): boolean => reading !== undefined && reading.missing === null && reading.value !== null;

const opening = (total: number): string =>
  [
    `Research only: this is where a company sits among the ${total} that Lyra scans, on what Lyra has stored.`,
    'It is not advice and it forecasts no price.',
    'The weights are untested, so read it as a list of names to look into.',
  ].join(' ');

function listed(ranked: readonly Ranked[], horizon: RankHorizon, most: number, nameOf: (symbol: string) => string): string {
  return [
    `${VIEW[horizon]}, highest first:`,
    ...ranked.slice(0, most).map((row) => `${row.rank}. ${nameOf(row.symbol)}: ${figure(row.score)} out of 100, with ${figure(row.coverage, 0)}% of the weight measured.`),
  ].join('\n');
}

/** How much was measured, for the views given: said with every answer. */
function coverage(companies: readonly CompanyFactors[], horizons: readonly RankHorizon[], ranked: Record<RankHorizon, Ranked[]>): string {
  const total = companies.length;
  const counts = (i: number): boolean => horizons.some((horizon) => weightOf(horizon, i) > 0);
  const lines = horizons.map((horizon) => {
    const rows = ranked[horizon];
    const whole = rows.filter((row) => row.coverage >= wholeWeight(horizon)).length;
    return `${VIEW[horizon]}: ${rows.length} of ${total} companies placed, ${whole} with the whole weight measured.`;
  });
  const thin = FACTORS.map((factor, i) => ({ factor, i, count: companies.filter((company) => measured(company.readings[i])).length }))
    .filter(({ i, count }) => counts(i) && count < total)
    .sort((a, b) => a.count - b.count)
    .slice(0, 3);
  if (thin.length > 0) lines.push(`Least measured: ${list(thin.map(({ factor, count }) => `${lower(FACTOR_WORDS[factor])} for ${count}`))} of ${total} companies.`);
  const unread = FACTORS.filter((_, i) => counts(i) && companies.some((company) => company.readings[i]?.missing === 'not-read'));
  if (unread.length > 0) lines.push(`Lyra could not read ${list(unread.map((factor) => lower(FACTOR_WORDS[factor])))} just now, so nothing is counted there.`);
  const newest = FACTORS.flatMap((factor, i) => {
    if (!counts(i)) return [];
    const last = companies.flatMap((company) => { const reading = company.readings[i]; return measured(reading) && reading?.asOf ? [reading.asOf.slice(0, 10)] : []; }).sort().at(-1);
    return last ? [`${lower(FACTOR_WORDS[factor])} ${day(last)}`] : [];
  });
  if (newest.length > 0) lines.push(`Newest figures: ${list(newest)}.`);
  lines.push('A factor with no figure adds nothing either way, so a company with little measured sits near 50.');
  return lines.join('\n');
}

/** One factor of one company: its place and what is behind it, or why it has none. */
function factorLine(reading: FactorReading, weight: number | null): string {
  const name = weight === null ? FACTOR_WORDS[reading.factor] : `${FACTOR_WORDS[reading.factor]}, ${figure(weight, 0)} of 100 in this view`;
  if (!measured(reading)) {
    const why = reading.missing === 'too-old' && reading.asOf ? `the newest figure, from ${day(reading.asOf)}, is too old to count` : WHY_MISSING[reading.missing ?? 'not-collected'];
    return `- ${name}: not measured, because ${why}.`;
  }
  const behind = BEHIND[reading.factor](reading.figures);
  const source = [reading.source, ...(reading.asOf ? [day(reading.asOf)] : [])].join(', ');
  return `- ${name}: ${figure(reading.value ?? 0, 2)}${behind ? `, from ${behind}` : ''} (${source}).`;
}

function companyBlock(company: CompanyFactors, horizons: readonly RankHorizon[], ranked: Record<RankHorizon, Ranked[]>, nameOf: (symbol: string) => string): string {
  const only = horizons.length === 1 ? horizons[0]! : null;
  const places = horizons.map((horizon) => {
    const at = ranked[horizon].find((row) => row.symbol === company.symbol);
    return at
      ? `- ${VIEW[horizon]}: place ${at.rank} of ${ranked[horizon].length}, ${figure(at.score)} out of 100, with ${figure(at.coverage, 0)}% of the weight measured.`
      : `- ${VIEW[horizon]}: not placed, because nothing that counts in it was measured.`;
  });
  const behind = company.readings.flatMap((reading, i) => {
    const weight = only ? weightOf(only, i) : null;
    return weight === 0 ? [] : [factorLine(reading, weight)];
  });
  return [
    `${nameOf(company.symbol)}:`,
    ...places,
    'What is behind it, each placed from -1 for the lowest of the scanned companies to 1 for the highest:',
    ...behind,
  ].join('\n');
}

export const RANKING_UNREAD: RankedReply = {
  text: ['Lyra could not read its stored figures just now, so it has no ranking to give.', 'Nothing was worked out another way.'].join('\n\n'),
  suggestions: [],
};

/**
 * The answer, from the factor rows as read. `'unread'` is a read that failed or ran out of time: it is said as that,
 * never as an empty ranking. `scanned` gives each symbol its company name.
 */
export function rankedReply(asked: RankingAsk, companies: readonly CompanyFactors[] | 'unread', scanned: readonly Named[]): RankedReply {
  if (companies === 'unread' || companies.length === 0) return RANKING_UNREAD;
  const rows: readonly CompanyFactors[] = companies;
  const nameOf = (symbol: string): string => {
    const company = scanned.find((row) => row.symbol === symbol)?.companyName;
    return company && company !== symbol ? `${company} (${symbol})` : symbol;
  };
  const horizons: readonly RankHorizon[] = asked.horizon ? [asked.horizon] : RANK_HORIZONS;
  const ranked = Object.fromEntries(RANK_HORIZONS.map((horizon) => [horizon, rank(rows, horizon)] as const)) as Record<RankHorizon, Ranked[]>;
  if (horizons.every((horizon) => ranked[horizon].length === 0)) {
    return {
      text: [`None of the ${rows.length} companies Lyra scans had a factor measured just now, so there is no ranking to give.`, coverage(rows, horizons, ranked)].join('\n\n'),
      suggestions: [],
    };
  }
  const others = RANK_HORIZONS.filter((horizon) => horizon !== asked.horizon).slice(0, 2).map((horizon) => `Rank the companies ${VIEW_ASKED[horizon]}`);

  if (asked.symbols.length > 0) {
    const blocks = asked.symbols.map((symbol) => {
      const company = rows.find((row) => row.symbol === symbol);
      return company ? companyBlock(company, horizons, ranked, nameOf) : `${nameOf(symbol)}: Lyra holds no factors for it, so it has no place.`;
    });
    return {
      text: [opening(rows.length), ...blocks, coverage(rows, horizons, ranked)].join('\n\n'),
      suggestions: [`Rank the companies ${VIEW_ASKED[asked.horizon ?? 'three-year']}`, `What does ${asked.symbols[0]!} do?`],
    };
  }

  const most = asked.horizon ? MOST_LISTED : MOST_LISTED_EACH;
  return {
    text: [opening(rows.length), ...horizons.filter((horizon) => ranked[horizon].length > 0).map((horizon) => listed(ranked[horizon], horizon, most, nameOf)), coverage(rows, horizons, ranked)].join('\n\n'),
    suggestions: others,
  };
}
