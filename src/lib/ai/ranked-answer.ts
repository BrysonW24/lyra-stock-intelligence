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
 * So a question is ranked only when it asks nothing more than the ranking: every word in it is a ranking word, a view
 * or a scanned company. A ranking question with something more gets a plain answer to that, never the list:
 * which to buy is refused as advice, what will return most is refused as a forecast, another measure ("by dividend
 * yield") is refused as one Lyra does not rank by, and a company Lyra does not scan is said to be that. Anything else
 * goes on as it did.
 */
import { adviceRefusal } from '@/lib/ai/advice-question';
import { ALSO_CALLED, askedNames, writtenNames } from '@/lib/ai/asked-names';
import { writtenDay } from '@/lib/local-day';
import { stoppedModel } from '@/lib/models/standing';
import { FACTORS, type CompanyFactors, type Factor, type FactorReading, type MissingReason } from '@/lib/research/factors';
import { rank, type Ranked } from '@/lib/research/rank';
import type { SignalRow } from '@/types/scanner';

export type RankHorizon = Parameters<typeof rank>[1];
export const RANK_HORIZONS: readonly RankHorizon[] = ['recovery', 'six-month', 'three-year'];

export interface RankingAsk {
  /** The view asked for. With none named, all three are given. */
  horizon: RankHorizon | null;
  /** The scanned companies the question names, all of them. Empty for a question about all companies. */
  symbols: string[];
  /** The companies it names that Lyra does not scan, as the answer will write them. */
  notScanned: string[];
  /** Set when the question asks for the evidence for a company, against it, or both: the side it asked for. */
  weighs?: Weighs;
}

/** The side of the evidence a question asks for. */
export type Weighs = 'both' | 'for' | 'against';

/** Why a ranking question gets no list: it asks which to trade, what will return most, or for a measure Lyra does not rank by. */
export type RankingRefusal = 'advice' | 'forecast' | 'measure';
export type RankingQuestion = RankingAsk | { refuse: RankingRefusal } | null;

export interface RankedReply {
  text: string;
  suggestions: string[];
}

type Named = Pick<SignalRow, 'symbol' | 'companyName'>;

/** A company's place takes ten lines or more, so two is a full answer. Any more are named as left out. */
const MOST_COMPANIES = 2;
/** The names listed for one view, and for each view when all three are given. */
const MOST_LISTED = 5;
const MOST_LISTED_EACH = 3;

const RANKS = /\brank(?:s|ed|ing|ings)?\b/i;
const ASSESSES = /\bassess(?:es|ed|ment|ments)?\b/i;
const STANDS_OUT = /\b(?:top|best|strongest|highest|leading)\b/i;
const COMPANIES = /\b(?:compan(?:y|ies)|stocks?|shares|names|businesses)\b/i;
/**
 * "Is Micron in good shape for the next six months?", "How does Micron look over three years?": how a named company
 * stands over a view. What Lyra holds on that is its place in the view with every factor behind it. The live question
 * went to a model and its answer was stopped by a check, so the reader got nothing (live walk of 1 January 2027).
 */
/**
 * The how-it-stands words alone, and a plain request to use all Lyra holds. Taken out before asking what else the
 * question holds: "How does Micron's revenue look over three years?" asks about revenue, and got Micron's place
 * (a reader's finding, 1 January 2027).
 */
const STANDS_WORDS = /\bin (?:good|bad|poor|great|decent|better|worse|what) shape\b|\bshaping up\b|\bwell[\s-]placed\b|\b(?:well|badly|poorly) positioned\b|\b(?:look|looks|looking|stand|stands|placed|positioned)\b/i;
const USE_ALL = /\b(?:use|using|with|from|on) (?:everything|all) (?:that )?(?:you|lyra) (?:hold|holds|have|has|know|knows)\b/i;
/**
 * "What is the evidence for and against Micron?": what Lyra holds for and against a scanned company is each of its
 * nine factors, with its date and where it places the company. The live question went to a model, which used five
 * records and none of the ranking, said Lyra held nothing against Micron under 34 insider sales, left a heading empty
 * and brought in a company nobody had asked about (live walk of 1 January 2027).
 */
const FOR_AND_AGAINST = /\b(?:evidence|case|arguments?) (?:both )?for (?:and|or) against\b|\bpros and cons\b/i;
/** One side only: "What is the evidence against Micron?", "the case for Micron", "what counts against Micron". */
const ONE_SIDE = /\b(?:evidence|case|arguments?) (?:(?:is|are) there |there (?:is|are) |(?:do you|does lyra) (?:have|hold) )?(for|against)\b|\b(?:counts?|goes|weighs?) (against)\b/i;
/** "The bull case for Micron" asks for what is for it, and "the bear case for Micron" for what is against it. */
const BULL_CASE = /\bbull(?:ish)? (?:cases?|arguments?)\b/i;
const BEAR_CASE = /\bbear(?:ish)? (?:cases?|arguments?)\b/i;
/** Both at once: "the bull and bear cases for Micron". */
const BULL_AND_BEAR = /\b(?:bull(?:ish)? (?:and|or|versus|vs) bear(?:ish)?|bear(?:ish)? (?:and|or|versus|vs) bull(?:ish)?) (?:cases?|arguments?)\b/i;
/** Who is asked to have the evidence: "What evidence do you hold against Micron?". Taken out whole, so "hold" alone stays a word. */
const WHO_HOLDS_IT = /\b(?:do you|does lyra) (?:have|hold)\b/i;
/** The words of that question alone. The rest of it is asked of `wordsBeside`, as for how a company stands. */
const EVIDENCE_WORDS = /\b(?:evidence|cases?|arguments?|both|or|pros|cons|there|counts?|goes|weighs?|make|any|bull(?:ish)?|bear(?:ish)?)\b/i;

/** The side a question asks for, or null when it asks for no evidence. "For X and against Y" is taken as both. */
function sideAsked(question: string): Weighs | null {
  if (FOR_AND_AGAINST.test(question) || BULL_AND_BEAR.test(question)) return 'both';
  const bull = BULL_CASE.test(question);
  const bear = BEAR_CASE.test(question);
  if (bull || bear) return bull && bear ? 'both' : bear ? 'against' : 'for';
  const one = ONE_SIDE.exec(question);
  if (!one) return null;
  const side = (one[1] ?? one[2] ?? '').toLowerCase();
  return side === 'against' ? 'against' : /\bagainst\b/i.test(question) ? 'both' : 'for';
}
const HOW_IT_STANDS = /\bin (?:good|bad|poor|great|decent|better|worse|what) shape\b|\bshaping up\b|\bwell[\s-]placed\b|\b(?:well|badly|poorly) positioned\b|\bhow (?:does|do|is|are) .{0,60}\b(?:look|looks|looking|stand|stands|placed|positioned)\b/i;
const ALL_OF_THEM = /\b(?:whole|entire|full) (?:database|universe|scan|list)\b|\bevery (?:company|stock|name)\b|\ball (?:of )?(?:the |your |lyra['\u2019]s )?(?:companies|stocks|names)\b|\brank (?:everything|them all|all of them|it all|the lot)\b/i;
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

/**
 * The companies the ranking is of: every one the scan is switched on for, whether or not it has a signal row yet
 * (research/factors.ts reads the same list), and any other with a row. A company only in `signals` would be told it
 * has no place while the ranking places it.
 */
export function rankedCompanies(signals: readonly Named[], listed: readonly (Named & { isActive: boolean; scanEnabled?: boolean })[] = []): Named[] {
  const held = new Set(signals.map((row) => row.symbol));
  return [...signals, ...listed.filter((row) => row.isActive && row.scanEnabled !== false && !held.has(row.symbol))].map(({ symbol, companyName }) => ({ symbol, companyName }));
}

/** A cheap first look, before the scan is read for its names. */
export function mayAskForRanking(question: string): boolean {
  return (RANKS.test(question) || ASSESSES.test(question) || STANDS_OUT.test(question) || HOW_IT_STANDS.test(question) || sideAsked(question) !== null)
    && !ANOTHER_SUBJECT.test(question) && !HOW_IT_WORKS.test(question);
}

/** Buying and selling words. A ranking question with one of these asks which to trade. "Short term" is a view. */
const TRADES = /\b(?:buy|buying|purchase|purchasing|sell|selling|invest|investing|short(?![\s-]?term)|shorting)\b/i;
/** The words that come with them: "worth buying", "should buy", "to put money into". */
const WITH_A_TRADE = /\b(?:worth|good|should|right|time|put|money|into)\b/i;
/** What a price or a holding will do. The ranking is where a company sits today, so it is no answer to these. */
const THE_FUTURE = /\b(?:will|going to|returns?|upside|outperform(?:s|ed|ing)?|winners?|rise|go(?:ing)? up|double|make (?:me |us )?money|beat the market|forecasts?|predict(?:s|ed|ing|ions?)?)\b/i;
/** How a question names a measure: "by dividend yield", "on debt", "with the highest margins". */
const BY_A_MEASURE = /\b(?:by|on|in terms of|according to|based on|using|with the (?:most|best|highest|lowest|biggest|largest|least))\b/i;
/** Where the figures are kept, as a reader may put it: it asks nothing more. */
const WHERE_IT_IS_KEPT = /\bdatabase\b/i;
/** "What is the ranking?" speaks of every company without a word for them. */
const THE_RANKING = /\brankings?\b/i;
/** A count or a span the ranking does not have: "the top 10", "over five years". A company named with one goes on as it did. */
const A_NUMBER = /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twenty|dozen|hundred)\b/i;
/** Said of a name in no list Lyra has: its words are not given back. */
const NO_SUCH_NAME = 'a company by that name';
/** The most words a company's name is taken to be when Lyra has no record of it. */
const NAME_WORDS = 3;

/**
 * Every word a ranking question may hold besides its view and its scanned companies. One word more and it asks something
 * else. No number is here: "the top 10" and "over five years" ask for a list or a view this answer does not give.
 */
const PLAIN = new Set(
  ('a against all among amongst an and are as assess assessed assesses assessment assessments at best between business businesses by can come comes ' +
    'companies company compare compared could do does each entire every first for from full get give has have highest horizon how i in ' +
    'is it its leading list lyra me most name names next now of on one order ordered other others out over overall place placed places please rank ' +
    'ranked ranking rankings ranks rest scan scanned scans see share shares show sit sits stand stands stock stocks strongest tell that the them ' +
    'these they this those to today top universe us versus view views vs was we what where which whole who with would you your').split(' '),
);
const without = (text: string, taken: readonly RegExp[]): string => taken.reduce((left, said) => left.replace(new RegExp(said.source, 'gi'), ' '), text);
const wordsOf = (text: string): string[] => text.replace(/['\u2019]s\b/g, '').replace(/['\u2019]/g, '').match(/[A-Za-z0-9]+/g) ?? [];

/** The words left, as written, once the view, the ranking's own words and these companies are taken out. None left: it asks only the ranking. */
function wordsBeside(asked: string, named: readonly Named[]): string[] {
  // What people call a company is its name too: "TSMC" found Taiwan Semiconductor, then stood here as a word the
  // ranking had no use for, and "Where does TSMC rank?" went to a model that said it had no rank (live walk, 1 January 2027).
  const names = new Set(named.flatMap(({ symbol, companyName }) => [...wordsOf(symbol), ...writtenNames(companyName).flatMap(wordsOf), ...(ALSO_CALLED[symbol] ?? []).flatMap(wordsOf)]).map((word) => word.toLowerCase()));
  // "US" in capitals is the country, not "show us".
  return wordsOf(without(asked, [ALL_OF_THEM, WHERE_IT_IS_KEPT, ...VIEW_SAID.map(([, said]) => said)])).filter((word) => word === 'US' || (!PLAIN.has(word.toLowerCase()) && !names.has(word.toLowerCase())));
}

/**
 * The companies among these that the words name: a ticker in capitals, or a name with its capital. Lower case is
 * not enough here, because these are words the ranking has no use for, and most such words are not names. The
 * question's first word has a capital whatever it is, and "AI" is the subject, never C3.ai.
 */
function namedIn(words: readonly string[], first: string | undefined, companies: readonly Named[]): Named[] {
  const proper = words.filter((word) => /^[A-Z]/.test(word) && word !== first && word !== 'AI');
  const said = new Set(proper.map((word) => word.toLowerCase()));
  return companies.filter(
    ({ symbol, companyName }) =>
      proper.includes(symbol) ||
      writtenNames(companyName).some((written) => {
        const parts = wordsOf(written);
        return parts.length > 0 && parts.every((part) => said.has(part.toLowerCase()));
      }),
  );
}

/**
 * What the question asks of the ranking: null when it asks something else, a refusal when it is a ranking question
 * that asks for more than a place. `scanned` is the companies the ranking is of (`rankedCompanies`). `known` is every company Lyra has a name for,
 * scanned or not, so one it does not scan can be said to be that.
 */
export function rankingAsk(question: string, scanned: readonly Named[], known: readonly Named[] = scanned): RankingQuestion {
  const asked = question.replace(/\s+/g, ' ').trim();
  if (!mayAskForRanking(asked)) return null;
  if (A_NUMBER.test(without(asked, VIEW_SAID.map(([, said]) => said)))) return null;
  const horizon = VIEW_SAID.find(([, said]) => said.test(asked))?.[0] ?? null;
  const symbols = askedNames(scanned, asked, null);
  const named = scanned.filter((row) => symbols.includes(row.symbol));
  const ranks = RANKS.test(asked);
  // How a company stands: only with a company named and a view said, never with a word of trading or of the future,
  // and only when the question holds nothing else. "How does Micron look?" with no view goes on as it did, to the
  // stock's own read. One word more ("revenue", "recent", "Tesla", "ago") and it asks something this answer does not give.
  // The evidence for and against a company needs no view: with none said, every view is given, as for "Assess Micron".
  if (!ranks && !ASSESSES.test(asked) && !STANDS_OUT.test(asked)) {
    const weighs = sideAsked(asked);
    const onlyThat = symbols.length > 0 && (weighs !== null || horizon !== null) && !TRADES.test(asked) && !THE_FUTURE.test(asked)
      && wordsBeside(without(asked, [STANDS_WORDS, USE_ALL, ...(weighs ? [WHO_HOLDS_IT, EVIDENCE_WORDS] : [])]), named).length === 0;
    return onlyThat ? { horizon, symbols, notScanned: [], ...(weighs ? { weighs } : {}) } : null;
  }
  const aboutCompanies = ranks
    ? // "Where do I rank?" names no company and speaks of none. "Rank the whole database" speaks of them all.
      symbols.length > 0 || COMPANIES.test(asked) || THE_RANKING.test(asked) || ALL_OF_THEM.test(asked)
    : ASSESSES.test(asked)
      ? // "Assess Micron" is about one company. With no name it could be about anything.
        symbols.length > 0
      : // "The strongest companies for the long term": a list, and only when it says how long or says all of them.
        symbols.length === 0 && COMPANIES.test(asked) && (horizon !== null || ALL_OF_THEM.test(asked));

  const beside = wordsBeside(asked, named);
  if (beside.length === 0) return aboutCompanies ? { horizon, symbols, notScanned: [] } : null;

  // "Rank the companies by dividend yield": a ranking question up to the measure, and a measure that is not the ranking's.
  const measureAt = asked.search(BY_A_MEASURE);
  if (measureAt > 0 && aboutCompanies && wordsBeside(asked.slice(0, measureAt), named).length === 0 && wordsBeside(asked.slice(measureAt), named).length > 0) return { refuse: 'measure' };

  // "The best stocks to buy", "the best returns over three years": a ranking question but for those words.
  const [trades, future] = [TRADES.test(asked), THE_FUTURE.test(asked)];
  if (trades || future) {
    const asksOnlyThat = aboutCompanies && wordsBeside(without(asked, [TRADES, WITH_A_TRADE, THE_FUTURE]), named).length === 0;
    return asksOnlyThat ? { refuse: trades ? 'advice' : 'forecast' } : null;
  }

  // "Where does Tesla rank?": a company Lyra has a name for that its scan does not cover, or a name it has no record of at all.
  if (!ranks && !ASSESSES.test(asked)) return null;
  const first = wordsOf(asked)[0];
  // `known` may hold a company twice (on file and in the wider list): it is said once.
  const unscanned = namedIn(beside, first, known.filter((row) => !scanned.some((own) => own.symbol === row.symbol))).filter((row, i, all) => all.findIndex((other) => other.symbol === row.symbol) === i);
  const unknown = wordsBeside(asked, [...named, ...unscanned]);
  const written = unscanned.map((row) => (row.companyName && row.companyName !== row.symbol ? `${row.companyName} (${row.symbol})` : row.symbol));
  if (unknown.length === 0) return written.length > 0 ? { horizon, symbols, notScanned: written } : null;
  // A name in no list of Lyra's is taken as one only when it is all the question adds, and is written as a name.
  // "Rank the Australian companies" asks for some of the companies, and "What is the Zacks ranking?" for somebody
  // else's list. Neither is a company called that, so a question with a word for companies or "ranking" goes on as it did.
  const aName = unknown.length <= NAME_WORDS && unknown.every((word) => /^[A-Z]/.test(word) && word !== first && word !== 'AI' && word !== 'US');
  return aName && symbols.length === 0 && unscanned.length === 0 && !COMPANIES.test(asked) && !THE_RANKING.test(asked) ? { horizon, symbols, notScanned: [NO_SUCH_NAME] } : null;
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
  // factors.ts measures it over 180 days (its DOWNSIDE_DAYS): older stored prices are not put right after a share split.
  downside: 'Deepest fall in 180 days',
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

/** The days of headlines Lyra keeps (scripts/prune-old-rows.sql). No headline counted is older, however far back factors.ts looks. */
const NEWS_DAYS = 10;

/** Tracked funds adding to a holding, less those cutting it, in words. */
function netFunds(net: number): string {
  if (net === 0) return 'as many tracked funds adding as cutting';
  const more = Math.abs(net);
  return `${more} more tracked ${more === 1 ? 'fund' : 'funds'} ${net > 0 ? 'adding than cutting' : 'cutting than adding'}`;
}

/** The figures behind one factor, in words, with the period they cover where factors.ts fixes one. Null when the reading does not carry them. */
const BEHIND: Record<Factor, (f: Record<string, number>) => string | null> = {
  technical: (f) => (has(f.score) ? `a score of ${figure(f.score)}` : null),
  financial: (f) => (has(f.salesGrowthPct) && has(f.operatingMarginPct) ? `sales growth of ${figure(f.salesGrowthPct)}% and an operating margin of ${figure(f.operatingMarginPct)}%` : null),
  funds: (f) => (has(f.netFunds) && has(f.fundsNaming) ? `${netFunds(Math.round(f.netFunds))}, among ${figure(f.fundsNaming, 0)} whose change could be checked` : null),
  insiders: (f) => (has(f.boughtUsd) && has(f.soldUsd) ? `insider purchases of ${dollars(f.boughtUsd)} and sales outside a plan of ${dollars(f.soldUsd)}, over the months Lyra holds` : null),
  awards: (f) => (has(f.awardsUsd) && has(f.shareOfValuePct) ? `net federal contracts of ${dollars(f.awardsUsd)} over two years, ${figure(f.shareOfValuePct, 2)}% of its market value` : null),
  chain: (f) => (has(f.groupMovedPct) ? `the companies on its links moved ${figure(f.groupMovedPct)}% over the stored price window` : null),
  theme: (f) => (has(f.groupMovedPct) ? `the companies in its ${has(f.industryOthers) ? 'industry' : 'themes'} moved ${figure(f.groupMovedPct)}% over the stored price window` : null),
  news: (f) => (has(f.averageTone) && has(f.headlines) ? `an average tone of ${figure(f.averageTone, 2)} over ${figure(f.headlines, 0)} headlines in the last ${NEWS_DAYS} days` : null),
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
  // Each factor's newest figure, with where it came from: a list answer names its sources as a company's does.
  const newest = FACTORS.flatMap((factor, i) => {
    if (!counts(i)) return [];
    const dated = companies.flatMap((company) => {
      const reading = company.readings[i];
      return reading && measured(reading) && reading.asOf ? [{ asOf: reading.asOf, source: reading.source }] : [];
    });
    const last = dated.sort((a, b) => a.asOf.localeCompare(b.asOf)).at(-1);
    return last ? [`${lower(FACTOR_WORDS[factor])} ${day(last.asOf)} (${last.source})`] : [];
  });
  if (newest.length > 0) lines.push(`Newest figures, each with its source: ${newest.join('; ')}.`);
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

/**
 * The two sides of the evidence, said before the nine lines so neither can be lost under them. A factor is "for" a
 * company when it places it above the middle of the scanned companies and "against" when it places it under: each
 * factor is built with higher being better. The side the reader asked for comes first. A factor with no figure is on
 * neither side and is named as that, so nothing held is ever read as nothing against.
 */
function sideLines(company: CompanyFactors, only: RankHorizon | null, weighs: Weighs): string[] {
  const counted = company.readings.filter((_, i) => only === null || weightOf(only, i) !== 0);
  const placed = counted.filter(measured).map((reading) => ({ name: lower(FACTOR_WORDS[reading.factor]), value: reading.value ?? 0 }));
  const said = (rows: readonly { name: string; value: number }[]): string => list(rows.map((row) => `${row.name} (${figure(row.value, 2)})`));
  const above = placed.filter((row) => row.value > 0).sort((a, b) => b.value - a.value);
  const under = placed.filter((row) => row.value < 0).sort((a, b) => a.value - b.value);
  const middle = placed.filter((row) => row.value === 0);
  const none = counted.filter((reading) => !measured(reading)).map((reading) => lower(FACTOR_WORDS[reading.factor]));
  const forIt = above.length > 0
    ? `For it, placed above the middle of the scanned companies: ${said(above)}.`
    : 'For it: no measured factor places it above the middle of the scanned companies.';
  const againstIt = under.length > 0
    ? `Against it, placed under the middle of the scanned companies: ${said(under)}.`
    : 'Against it: no measured factor places it under the middle of the scanned companies.';
  const neither = [...(middle.length > 0 ? [`at the middle, ${list(middle.map((row) => row.name))}`] : []), ...(none.length > 0 ? [`not measured, ${list(none)}`] : [])];
  return [...(weighs === 'against' ? [againstIt, forIt] : [forIt, againstIt]), ...(neither.length > 0 ? [`On neither side: ${neither.join('; ')}.`] : [])];
}

function companyBlock(company: CompanyFactors, horizons: readonly RankHorizon[], ranked: Record<RankHorizon, Ranked[]>, nameOf: (symbol: string) => string, weighs?: Weighs): string {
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
    ...(weighs ? sideLines(company, only, weighs) : []),
    'What is behind it, each placed from -1 for the lowest of the scanned companies to 1 for the highest:',
    ...behind,
  ].join('\n');
}

/**
 * A company named after the first two: its place in each view asked for, on one line, without the factors behind it.
 * Three companies asked about get three places. Only "to keep the answer short" was said of the third before.
 */
function placeLine(symbol: string, horizons: readonly RankHorizon[], ranked: Record<RankHorizon, Ranked[]>, nameOf: (symbol: string) => string): string {
  const places = horizons.map((horizon) => {
    const at = ranked[horizon].find((row) => row.symbol === symbol);
    return at ? `${VIEW[horizon]} place ${at.rank} of ${ranked[horizon].length}` : `${VIEW[horizon]} not placed`;
  });
  return `${nameOf(symbol)}, not shown in full to keep the answer short: ${list(places)}.`;
}

/** True of a company outside the scan, of one on file with its scan switched off, and of one Lyra has stopped scanning. */
const notScannedLine = (name: string): string => `Lyra's scan does not cover ${name}, so it has no place in this ranking.`;

/** What the ranking is, said in each refusal so the reader knows what they can ask for. */
const WHAT_IT_IS = `Its ranking is where each scanned company sits today on nine measured factors: ${list(FACTORS.map((factor) => lower(FACTOR_WORDS[factor])))}.`;

/** The plain answer to a ranking question that asks for more than a place. No figure is in it, so none can be wrong. */
export function rankingRefusal(why: RankingRefusal, question: string, withheldBook: boolean): RankedReply {
  if (why === 'advice') return adviceRefusal(question, withheldBook);
  const first =
    why === 'forecast'
      ? 'Lyra forecasts no price and no return, so it cannot say which companies do best from here.'
      : 'Lyra has one ranking and cannot order companies by another measure.';
  return {
    text: [first, WHAT_IT_IS, 'It is research with untested weights, not advice.'].join(' '),
    suggestions: stoppedModel('company-ranking') ? [] : ['Rank the companies over three years', 'Rank the companies over six months'],
  };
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
  // A ranking that failed its own test puts no company in order, whatever was asked of it.
  const stopped = stoppedModel('company-ranking');
  if (stopped) {
    return {
      text: [`Lyra's company ranking failed its test against the market on ${writtenDay(stopped.on)}, so it puts no company in order.`, 'Nothing was worked out another way.'].join('\n\n'),
      suggestions: [],
    };
  }
  // Only companies Lyra does not scan: that is the whole answer, whatever the read gave.
  if (asked.symbols.length === 0 && asked.notScanned.length > 0) {
    return {
      text: [...asked.notScanned.map(notScannedLine), `The ranking covers the ${scanned.length} companies on Lyra's scan.`].join('\n\n'),
      suggestions: [`Rank the companies ${VIEW_ASKED[asked.horizon ?? 'three-year']}`],
    };
  }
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
    const shown = asked.symbols.slice(0, MOST_COMPANIES);
    const leftOut = asked.symbols.slice(MOST_COMPANIES);
    const blocks = shown.map((symbol) => {
      const company = rows.find((row) => row.symbol === symbol);
      return company ? companyBlock(company, horizons, ranked, nameOf, asked.weighs) : `${nameOf(symbol)}: Lyra holds no factors for it, so it has no place.`;
    });
    return {
      text: [
        opening(rows.length),
        ...blocks,
        ...leftOut.map((symbol) => placeLine(symbol, horizons, ranked, nameOf)),
        ...asked.notScanned.map(notScannedLine),
        coverage(rows, horizons, ranked),
      ].join('\n\n'),
      suggestions: leftOut.length > 0
        ? leftOut.slice(0, 2).map((symbol) => `Where does ${symbol} rank?`)
        : [`Rank the companies ${VIEW_ASKED[asked.horizon ?? 'three-year']}`, `What does ${shown[0]!} do?`],
    };
  }

  const most = asked.horizon ? MOST_LISTED : MOST_LISTED_EACH;
  return {
    text: [
      opening(rows.length),
      ...horizons.filter((horizon) => ranked[horizon].length > 0).map((horizon) => listed(ranked[horizon], horizon, most, nameOf)),
      // Every company with a factor measured has a place, however little of the weight that is. Said only when the list is shorter than that.
      ...(horizons.some((horizon) => ranked[horizon].length > most) ? ['Every placed company has a rank, and only the leading names are listed here: ask for any company by name to see its place.'] : []),
      coverage(rows, horizons, ranked),
    ].join('\n\n'),
    suggestions: others,
  };
}
