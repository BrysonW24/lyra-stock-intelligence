/**
 * The answer Lyra gives when no model can: the engine's own figures, without commentary.
 *
 * The free pool of open models is a daily allowance, and it runs out. "Try again later" would
 * leave someone who asked about their book with nothing - but the answer to most questions is
 * mostly figures the engine has already computed, and those need no model. So when the pool cannot
 * answer, chat says so in one line and prints what the dashboard holds for the tickers the question
 * named (or for the reader's own book, or the day's brief when it named none).
 *
 * Three things it will not do:
 *   * PRINT A SAMPLE AS A FIGURE. The no-account screen keeps an authored sample row on display
 *     when a live recompute fails (`SignalRow.sample`). Those rows are never printed here, and the
 *     day's brief is only used when its market backdrop is live.
 *   * ANSWER A DIFFERENT QUESTION. Asked about a ticker the scan has no live figures for, it says
 *     so. It does not offer the reader's book, or anything else, in its place. A question that names no company and
 *     points back at one ("and what is its score?") is about that one.
 *   * HAND OUT A SHORTLIST. With nothing specific to show it gives the count of setups by status -
 *     never "the highest scores right now", which reads like a list of picks.
 *
 * Everything here is composed by code from scanner rows: there is no model text to guard, and
 * nothing that is not already on the caller's own screen.
 */
import type { DashboardData, SignalRow } from '@/types/scanner';
import { scoreSource, type DailyBrief } from '@/lib/daily-brief';
import { askedNames, pointedAt } from '@/lib/ai/asked-names';
import { extractSymbols } from '@/lib/ai/question-signals';
import { formatSignedPercent, formatVolumeRatio } from '@/lib/format';
import { dayLabel } from '@/lib/local-day';
import { exchangeDayOf } from '@/lib/price-as-of';
import { partsAfter } from '@/lib/score-change';
import { comparedText } from '@/lib/score-comparison';
import { isKnown, scoredAtWords, scoreText } from '@/lib/score-words';

const STATUS_WORDS: Record<string, string> = {
  strong_setup: 'strong setup',
  watchlist_setup: 'watchlist setup',
  weakening: 'weakening',
  invalidated: 'invalidated',
  no_signal: 'no signal',
};

/** The order the statuses are counted in - the engine's own, strongest first. */
const STATUS_ORDER: Array<[status: string, one: string, many: string]> = [
  ['strong_setup', 'strong setup', 'strong setups'],
  ['watchlist_setup', 'watchlist setup', 'watchlist setups'],
  ['weakening', 'weakening', 'weakening'],
  ['invalidated', 'invalidated', 'invalidated'],
  ['no_signal', 'with no signal', 'with no signal'],
];

const MAX_NAMES = 4;
const MAX_BRIEF_LINES = 4;

/**
 * Why there is no written answer. `used_up`: the day's free allowance is spent. `unavailable`: the
 * providers are busy, down or misconfigured - the reader is told the truth either way.
 */
export type FiguresReason = 'used_up' | 'unavailable' | 'not_configured';

export const FIGURES_ONLY_LEADS: Record<FiguresReason, string> = {
  not_configured: "A model is unavailable here. These figures come from Lyra’s scan.",
  used_up: "Lyra's free answers are used up for the moment, so here are the engine's own figures without commentary.",
  unavailable: "Lyra's free model could not answer just now, so here are the engine's own figures without commentary.",
};
/** The same, over an answer that is not the scan's figures: the calendar, a lesson, a page to open. */
export const TOPIC_LEADS: Record<FiguresReason, string> = {
  not_configured: "A model is unavailable here, so this comes from Lyra's own pages.",
  used_up: "Lyra's free answers are used up for the moment, so this comes from Lyra's own pages.",
  unavailable: "Lyra's free model could not answer just now, so this comes from Lyra's own pages.",
};
export const FIGURES_ONLY_CLOSE = 'Ask again in a few minutes for a written answer.';
/** The last line once the whole day's count is known to be spent: minutes would not help. `backAt` is "11am Sydney time". */
export const figuresSpentClose = (backAt: string) => `Written answers come back at ${backAt}.`;

/** Capitals that are not a ticker, and words written large for weight. One the scan has is still found as a name. */
const SHORT_FORMS = new Set(
  ('ABS ADR AEDT AEST AGI AI API ASIC ASX ATH ATR AU AUD BOJ CAGR CEO CFO CGT CNY CPI CPU CTO DCF DIY EBIT ECB EMA EPS ESG ET ETF ETFS EU EUR EV FAQ FCF FED FOMC FX FY ' +
    'GBP GDP GPU HK IPO IPOS IT JPY LLM LLMS LSE MACD ML NAV NFP NYSE NZ NZD OK OPEC PCE PDF PE PPI RBA REIT REITS ROE ROI ROIC RSI SEC SMA SMSF SPX TLDR TV UK US USA USD VIX VWAP YTD ' +
    'ALL AM AND ANY BUT BUY DO HOLD HOW IF IN IS MY NEW NO NOT NOW OF ON OR PM SELL THE TO TODAY WHAT WHEN WHICH WHY YES').split(' '),
);

/** The tickers a question has in it as a reader writes them, a made-up one included: in capitals, or after a dollar sign. */
function tickersWritten(question: string): string[] {
  const found: string[] = [];
  for (const line of question.split('\n')) {
    // A line typed all in capitals says nothing about which word is a ticker.
    const shouted = !/[a-z]/.test(line) && (line.match(/[A-Z]+/g) ?? []).length > 2;
    for (const [, dollar, word] of line.matchAll(/(\$?)\b([A-Z]{2,5}(?:\.[A-Z]{1,3})?)\b/g)) {
      if (dollar || (!shouted && !SHORT_FORMS.has(word!))) found.push(word!);
    }
  }
  return found;
}

/** Words with a capital that are no company: days, months, places, the bodies and indexes people ask about, Lyra's own pages, and the words of a scan. */
const NOT_A_COMPANY = new Set(
  ('mon tue wed thu fri sat sun jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december christmas easter ' +
    'america american asia asian australia australian britain british canada china chinese east england europe european germany hong india japan japanese kingdom kong korea london melbourne middle new ' +
    'russia south states sydney taiwan ukraine united york zealand ' +
    'bank congress fed federal house of reserve senate street treasury wall white average composite dow ftse industrial jones nasdaq nikkei poor russell standard ' +
    'ai alerts ask book briefing calendar cap caps circle economy home learn listings lyra market markets model names portfolio practice radar rising saved score settings setup setups slack small solo stock stocks telegram themes today watchlist whatsapp ' +
    'day eve evening morning year brief average bands bearish bollinger breakout bullish buy hold index momentum moving overbought oversold recovery relative sell signal signals stage strength strong trend volatility volume weak').split(' '),
);
/** What a question is about before it gets to a name: "how did my portfolio do with Commsec?" is about the portfolio. */
const ABOUT_ELSE = /\b(?:my|mine|portfolio|holdings?|watchlist|markets?|economy|inflation|interest rates?)\b/i;

/**
 * The names a question has in it that no scanned company goes by: "What about Rivian?". A name is one or more words
 * with a capital, inside a sentence, since the first word always has one. Nothing from a line With Every Word Like This.
 */
function namesWritten(question: string): string[] {
  const found: string[] = [];
  for (const sentence of question.split(/[.!?]\s+|\n/)) {
    const [, ...rest] = sentence.match(/[A-Za-z][\w'\u2019]*/g) ?? [];
    if (rest.length > 1 && rest.every((word) => /^[A-Z]/.test(word))) continue;
    for (const { 0: run, index } of sentence.matchAll(/(?<=[\w,'\u2019)]\s+)[A-Z][a-z][\w&-]*(?: (?:of |& )?[A-Z][\w&-]*)*/g)) {
      if (ABOUT_ELSE.test(sentence.slice(0, index))) break;
      if (!run.split(' ').every((word) => word === '&' || NOT_A_COMPANY.has(word.toLowerCase()))) found.push(run);
    }
  }
  return found;
}

/** One word on its own that is no company: a reply, a question word, or a figure asked for in short. */
const NOT_A_NAME_ALONE = new Set(
  ('hi hello hey thanks thank cheers ok okay yes yep no nope sure great good bad nice wow really why how what when where who which explain more continue go next stop help please sorry test maybe again nothing anything everything everyone ' +
    'dividend dividends earnings revenue profit profits sales debt cash margin margins results news price prices risk risks valuation insiders filings chart inflation interest rates tax crypto options shares bonds').split(' '),
);
/** A name with nothing round it: "Rivian?", "Rocket Lab". */
const NAME_ALONE = /^\s*([A-Z][a-z][\w&-]*(?: [A-Z][\w&-]*){0,2})\s*[?.!]*\s*$/;
/** A name a question opens on, beside another: "Rivian or NVDA?". */
const NAME_FIRST = /^\s*(?!(?:Compare|Is|Are|Was|Were|Do|Does|Did|Has|Have|Can|Could|Should|Will|Would|Why|How|What|Which|Who|When|Where|And|Or|But|Tell|Show|Give|If|The|Any|Both)\b)([A-Z][a-z][\w&-]*(?: [A-Z][\w&-]*){0,2})(?=\s*,|\s+(?:and|or|vs\.?|versus)\s)/;

function nameAlone(question: string): string[] {
  const name = NAME_ALONE.exec(question)?.[1];
  return name && !name.toLowerCase().split(' ').some((word) => NOT_A_NAME_ALONE.has(word) || NOT_A_COMPANY.has(word)) ? [name] : [];
}

/**
 * Names set beside one the scan has: "compare NVDA and Rivian". Only where the words join the two, so a product or a
 * person in a question about one company is not taken for a second one.
 */
function namesBeside(question: string, isKnown: (words: string) => boolean): string[] {
  const first = NAME_FIRST.exec(question)?.[1];
  const join = /^\s*compare\b/i.test(question) ? 'and|or|with|to' : 'and|or';
  const leftOf = new RegExp(String.raw`([\w.&-]+(?: [\w.&-]+)?)(?:\s*,|\s+(?:${join}))\s+$`, 'i');
  const rightOf = new RegExp(String.raw`^(?:\s*,|\s+(?:${join}))\s+([\w.&-]+(?: [\w.&-]+)?)`, 'i');
  const candidates = [...(first && !NOT_A_COMPANY.has(first.toLowerCase()) ? [first] : []), ...namesWritten(question).filter((name) => !first?.endsWith(` ${name}`))].filter((name) => !isKnown(name));
  const beside = (name: string, found: readonly string[]) => {
    const at = question.indexOf(name);
    const before = question.slice(0, at);
    const after = question.slice(at + name.length);
    if (/\b(?:vs\.?|versus|against|than)\s+$/i.test(before) || /^\s+(?:vs\.?|versus)\s/i.test(after)) return true;
    return [leftOf.exec(before)?.[1], rightOf.exec(after)?.[1]].some((words) => words !== undefined && (isKnown(words) || found.some((other) => words.includes(other))));
  };
  // Once more for each name found, so the last of "NVDA, Rivian and Lucid" is joined through the one before it.
  let found: string[] = [];
  for (let more = true; more;) {
    const next = candidates.filter((name) => found.includes(name) || beside(name, found));
    more = next.length > found.length;
    found = next;
  }
  return found;
}

function signalLine(signal: SignalRow): string {
  const status = STATUS_WORDS[signal.status] ?? signal.status.replace(/_/g, ' ');
  // Two days, since a price can be newer than the bar its score was read from.
  const moved = exchangeDayOf(signal);
  const at = scoredAtWords(signal.scoredDay ?? signal.scoredThrough);
  // A row with no score has no day for one.
  const scored = !isKnown(signal.score) ? '' : at ? `, scored ${at[0]!.toLowerCase()}${at.slice(1)}` : ', the day of the score not known';
  return (
    `- ${signal.symbol}: ${isKnown(signal.score) ? `score ${scoreText(signal.score)} (${comparedText(signal)}${partsAfter(signal)})` : 'no score yet'}, ${status}, ` +
    `${isKnown(signal.priceChange1d) ? `${formatSignedPercent(signal.priceChange1d)} on ${moved ? dayLabel(moved) : 'a day not known'}` : "day's move not read"}, RSI ${Math.round(signal.rsi)}, volume ${formatVolumeRatio(signal.volumeRatio)}${scored}`
  );
}

/** "On the scan now: 61 names - 3 strong setups, 12 watchlist setups, 16 weakening, ..." */
function countsLine(signals: SignalRow[]): string {
  const parts: string[] = [];
  for (const [status, one, many] of STATUS_ORDER) {
    const count = signals.filter((signal) => signal.status === status).length;
    if (count > 0) parts.push(`${count} ${count === 1 ? one : many}`);
  }
  const names = `${signals.length} ${signals.length === 1 ? 'name' : 'names'}`;
  return parts.length > 0 ? `- On the scan now: ${names} - ${parts.join(', ')}.` : `- On the scan now: ${names}.`;
}

/** The day's brief: its headline, whose figures they are, and its first lines. */
export function briefLines(brief: DailyBrief): string[] {
  return [
    brief.headline,
    ...(brief.sources?.length ? [`${brief.sources.join('. ')}.`] : []),
    ...brief.lines.slice(0, MAX_BRIEF_LINES).map((line) => `- ${line.label}: ${line.text}`),
  ];
}

/** The count of the scan and the close it is from. A sample gets no source. */
export function scanCounts(live: SignalRow[], mode: DashboardData['mode']): string[] {
  const from = mode === 'demo' ? null : scoreSource(live);
  return [countsLine(live), ...(from ? [`${from}.`] : [])];
}

/**
 * The tickers a question names, by ticker, company or usual name, as Ask reads a question for a model. A name the scan
 * does not have is still a name, by its ticker or, alone or beside another, as it was written ("Rivian"): the reader's own book or the day's brief is never shown in its place.
 */
function namesIn(question: string, live: readonly SignalRow[]): string[] {
  const universe = live.map((signal) => ({ symbol: signal.symbol, companyName: signal.companyName ?? signal.symbol }));
  const scannedIn = (words: string) => askedNames(universe, words, null).map((symbol) => symbol.toUpperCase());
  const scanned = scannedIn(question);
  const has = new Set(live.map((signal) => signal.symbol.toUpperCase()));
  // A share on another market is scanned as "BHP.AX" and typed as "BHP": that is one name, and the scan has it.
  const typedShort = new Set(scanned.map((symbol) => symbol.split('.')[0]!));
  const written = [...extractSymbols(question), ...tickersWritten(question)].filter((word) => has.has(word) || !typedShort.has(word));
  const known = [...new Set([...written, ...scanned])];
  const alone = nameAlone(question);
  const others = known.length > 0 ? namesBeside(question, (words) => scannedIn(words).length > 0 || tickersWritten(words).length > 0) : alone.length > 0 ? alone : namesWritten(question);
  return [...new Set([...known, ...others])];
}

/** The tickers a question is about: those it names, or those named before it when it points back at them. */
export function figuresAbout(question: string, signals: readonly SignalRow[], earlier: readonly string[]): string[] {
  const live = signals.filter((signal) => !signal.sample);
  const said = namesIn(question, live);
  return said.length > 0 ? said : pointedAt([...earlier, question], (each) => namesIn(each, live));
}

/**
 * The figures for a question. `ownSymbols` is the caller's book as the route knows it (the signed-in
 * portfolio, or the device-local holdings a no-account request carried) - used when the question
 * names no ticker of its own. `brief` is the day's brief, or null when its market backdrop is not
 * live: sample values are never printed as today's figures.
 */
export function figuresOnlyAnswer(
  question: string,
  data: DashboardData,
  brief: DailyBrief | null,
  ownSymbols: string[] = [],
  reason: FiguresReason = 'used_up',
  /** When written answers come back, only when the day's count is known to be spent. */
  backAt: string | null = null,
  /** The questions before this one, oldest first: one that names no company may be about theirs. */
  earlier: readonly string[] = [],
  /** What a question that names no company is about, already in words (`figures-topics.ts`): never the reader's book in its place. */
  topic: readonly string[] | null = null,
): string {
  const live = data.signals.filter((signal) => !signal.sample);
  const bySymbol = new Map(live.map((signal) => [signal.symbol.toUpperCase(), signal]));
  const named = figuresAbout(question, live, earlier);
  const asked = named.filter((symbol) => bySymbol.has(symbol));
  const missing = named.filter((symbol) => !bySymbol.has(symbol)).slice(0, MAX_NAMES);
  // The reader's own book answers a question that named nothing - never one that named something else.
  const answered = named.length === 0 ? topic : null;
  const own = named.length === 0 && !answered ? [...new Set(ownSymbols.map((symbol) => symbol.toUpperCase()))].filter((symbol) => bySymbol.has(symbol)) : [];
  const wanted = (asked.length > 0 ? asked : own).slice(0, MAX_NAMES);

  const lines: string[] = [(answered ? TOPIC_LEADS : FIGURES_ONLY_LEADS)[reason], ...(answered ?? [])];
  const peerQuestion = /\bpeers?\b/i.test(question);
  const activityQuestion = /\bwhat does\b[^?]{0,90}\bdo\b|\bwhat (kind|type) of business\b/i.test(question);
  // "How much cash should I keep?" is about the reader's own money, never a company's.
  const debtOrCash = named.length > 0 && /(?<!\bmy )\b(debts?|cash|balance sheet)\b/i.test(question);
  const resultQuestion = debtOrCash || /\b(revenue|sales|earnings|profit|margin|filing|report|results?|business|fundamentals?)\b/i.test(question);
  const companyQuestion = peerQuestion || activityQuestion || resultQuestion;
  if (companyQuestion && wanted.length === 1) {
    const row = bySymbol.get(wanted[0]!);
    const name = row?.companyName?.trim();
    if (name && name.toUpperCase() !== wanted[0]) lines.push(`${name} (${wanted[0]}):`);
  }
  if (companyQuestion && wanted.length > 0) {
    if (peerQuestion) {
      lines.push('This scan cannot rank the company against peers.', 'Use comparable, dated reports from each company.');
    } else if (activityQuestion && !resultQuestion) {
      lines.push('This scan cannot tell what the company does.', 'Check the company description in its latest filing.');
    } else {
      lines.push("This scan cannot verify the company's business results.", 'Check a dated company report for the period you asked about.');
    }
  }
  for (const symbol of wanted) lines.push(signalLine(bySymbol.get(symbol)!));
  if (missing.length > 0) {
    lines.push(`- ${missing.join(', ')}: no live figures on the scan right now, so there is nothing to show for ${missing.length === 1 ? 'it' : 'them'}.`);
  }
  if (wanted.length === 0 && missing.length === 0 && !answered) {
    if (brief && brief.lines.length > 0) {
      lines.push(...briefLines(brief));
    } else if (live.length > 0) {
      lines.push(...scanCounts(live, data.mode));
    } else {
      lines.push('- No live figures are available right now.');
    }
  }
  if (reason !== 'not_configured') lines.push(backAt ? figuresSpentClose(backAt) : FIGURES_ONLY_CLOSE);
  return lines.join('\n');
}
