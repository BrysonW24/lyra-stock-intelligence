import type { SignalRow } from '@/types/scanner';

/** The most names one question is given scan rows for: the open page's and five more. */
const ASKED_NAMES = 6;

/**
 * Tickers and company names that are also everyday words: in lower case, or a line typed all in capitals, they mean the word.
 * "meta" is not here: in a question to Ask it is nearly always the company, and missing it leaves Ask without Meta's own score.
 */
const EVERYDAY = new Set(
  ('ad affirm ai all am an any app are arm as asana at be best big bill block box by cadence can car cash cat check coherent coin cost dash data do dock elastic eu eye fast form free fun gain gap go ' +
    'gold has he hi home hood hubs id if in is it key life live loan love low main mar match me mercury microchip my net new news next nice no now of ok on one open or oracle out path pc peak ' +
    'pins play plug pm post pro pure re real ride rock run safe sea see shift shop site snap snow so spot square step strategy sun target team tech to toast true turn tv two uk unity up us visa vs we well wish wolf work you zoom').split(' '),
);

/** First words too general to stand for the company: "Applied" is not Applied Materials. */
const GENERAL = new Set('advanced american analog applied australian bank check commonwealth digital first general global international national new pacific palo southern super taiwan texas the united western'.split(' '));

/**
 * What people call a company the scan lists under another name: Google is Alphabet there, TSMC is Taiwan Semiconductor,
 * Lilly is Eli Lilly, and MercadoLibre is as often written in two words. In small letters; two words are looked for
 * side by side.
 */
export const ALSO_CALLED: Readonly<Record<string, readonly string[]>> = {
  GOOGL: ['google'], GOOG: ['google'], META: ['facebook'], TSM: ['tsmc'], LLY: ['lilly'], MELI: ['mercado libre'],
};

const LEGAL_WORDS = /\b(?:inc|corp|corporation|ltd|limited|plc|co|holdings?|group|class [a-z])\b/gi;
const words = (text: string) => text.match(/[A-Za-z0-9]+/g) ?? [];

/** Is the word meant as a name here? An everyday word only when it is written as the name is. */
const meant = (word: string, asWritten: boolean, shouted: boolean) => !EVERYDAY.has(word.toLowerCase()) || (asWritten && !shouted);

/** The tickers a line has in it, as capitals. */
function tickersIn(line: string, shouted: boolean): Set<string> {
  const found = new Set<string>();
  for (const { 0: whole, 1: dollar, 2: word, index } of line.matchAll(/(\$?)\b([A-Za-z][A-Za-z0-9]{0,5}(?:\.[A-Za-z]{1,3})?)\b/g)) {
    const ticker = word!.toUpperCase();
    const capitals = word === ticker;
    if (!dollar) {
      // "AI" is the subject, not C3.ai, however it is written.
      if (ticker === 'AI' || !meant(word!, capitals, shouted)) continue;
      // One letter alone is a ticker; the ones in "S&P", "P/E" and "it's" are not.
      if (ticker.length === 1 && (!capitals || shouted || /[\w&/.'\u2019]/.test(line[index - 1] ?? ' ') || /[\w&/.'\u2019]/.test(line[index + whole.length] ?? ' '))) continue;
    }
    found.add(ticker);
  }
  return found;
}

/** True when the line has the company's name, or the short form people use: "Micron" for "Micron Technology", "Palo Alto" for "Palo Alto Networks". */
function saysCompany(line: string[], company: string, shouted: boolean): boolean {
  const full = words(company);
  const name = words(company.replace(LEGAL_WORDS, ' '));
  const has = (part: string[]) =>
    line.some((_, at) => part.every((word, i) => line[at + i]?.toLowerCase() === word.toLowerCase()) && (part.length > 1 || meant(part[0]!, /^[A-Z]/.test(line[at]!), shouted)));
  if ((full.length > 1 && has(full)) || (name.length > 1 && has(name))) return true;
  if (name.length > 2 && has(name.slice(0, 2))) return true;
  return Boolean(name[0] && name[0].length > 2 && !(name.length > 1 && GENERAL.has(name[0].toLowerCase())) && has(name.slice(0, 1)));
}

/** What people write for a company: its whole name, the name without "Inc" or "Holdings", and the short form when it can only mean the company. */
export function writtenNames(company: string): string[] {
  const name = company.replace(LEGAL_WORDS, ' ').replace(/[^\w\s&.'-]/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = name.split(' ');
  const first = parts[0]!;
  const short = parts.length > 1 && first.length > 2 && !GENERAL.has(first.toLowerCase()) && !EVERYDAY.has(first.toLowerCase());
  return [...new Set([company, name, ...(parts.length > 2 ? [parts.slice(0, 2).join(' ')] : []), ...(short ? [first] : [])])].filter((written) => written.length > 1);
}

/** A stock's page, the pages under it, and its page in Rising names, Small Caps or New listings. */
const STOCK_PAGE = /^\/(?:tickers\/([A-Za-z0-9.-]{1,12})(?:\/(?:more|events))?|(?:emerging-winners|small-caps|ipos)\/([A-Za-z0-9.-]{1,12}))$/;

/** The stock a page is about, from its address, or null for a page about no one stock. */
export function stockOnPage(path: string | null | undefined): string | null {
  const [, ticker, listed] = STOCK_PAGE.exec(path ?? '') ?? [];
  return (ticker ?? listed)?.toUpperCase() ?? null;
}

/**
 * The scanned names a question is about: the one whose page Ask was opened from, then the ones the reader wrote,
 * by ticker, company or the name most people use ("Google"). They are looked for in the scan's own rows, so any
 * name it scans can be found and none it does not scan is made up. All of them, however many.
 */
export function everyAskedName(signals: readonly Pick<SignalRow, 'symbol' | 'companyName'>[], typed: string, screen: string | null): string[] {
  const open = stockOnPage(screen);
  const said = new Set<string>();
  for (const line of typed.split('\n')) {
    const inLine = words(line);
    const shouted = inLine.length > 2 && !/[a-z]/.test(line);
    const tickers = tickersIn(line, shouted);
    const spoken = ` ${inLine.map((word) => word.toLowerCase()).join(' ')} `;
    for (const { symbol, companyName } of signals) {
      if (tickers.has(symbol) || tickers.has(symbol.split('.')[0]!) || saysCompany(inLine, companyName, shouted) || ALSO_CALLED[symbol]?.some((name) => spoken.includes(` ${name} `))) said.add(symbol);
    }
  }
  return [...new Set([...signals.filter((s) => s.symbol === open).map((s) => s.symbol), ...said])];
}

/** The first few of them, in the same order: Ask is given each one's row (buildGrounding, `asked`). */
export function askedNames(signals: readonly Pick<SignalRow, 'symbol' | 'companyName'>[], typed: string, screen: string | null): string[] {
  return everyAskedName(signals, typed, screen).slice(0, ASKED_NAMES);
}

/** Words that point back at a company named earlier: "its debt", "is it profitable?", "and the insiders?", "what about them?". */
const POINTS_BACK = /\b(?:it|its|they|their|theirs|them|that (?:one|company|stock|name)|the (?:company|stock|same))\b|^\s*(?:and|also|what about|how about)\b/i;

/**
 * The questions a follow-up is read with, oldest first. Ask reads the newest question and the one before it. When
 * neither names a company and both point back ("what about its debt?", then "and its insiders?"), it goes back
 * through the questions that also point back, to the last one that named a company. A question on the way that
 * points back at nothing is a change of subject: the search stops there, and no company is carried past it.
 * `names` gives the companies one question names.
 */
export function followedQuestions(questions: readonly string[], names: (question: string) => readonly string[]): string[] {
  const lastTwo = questions.slice(-2);
  if (questions.length < 3 || lastTwo.some((question) => names(question).length > 0 || !POINTS_BACK.test(question))) return lastTwo;
  for (let at = questions.length - 3; at >= 0; at -= 1) {
    const question = questions[at]!;
    if (names(question).length > 0) return questions.slice(at);
    if (!POINTS_BACK.test(question)) break;
  }
  return lastTwo;
}

const POINTERS = String.raw`its?|they|theirs?|them|that (?:one|company|stock|name)|the (?:company|stock|same)`;
/** A word that stands for a company named earlier. "The stock market" is not one. */
const STANDS_FOR_IT = new RegExp(String.raw`\b(?:${POINTERS})\b(?! market)`, 'i');
/** What a question is about when it is not that company: the reader's own book, the market, a list, a date. */
const ANOTHER_SUBJECT = /\b(?:my|mine|portfolio|holdings?|watchlist|markets?|index|indices|economy|calendar|tomorrow|week|setups?|radar|scan|small (?:caps?|companies)|companies|stocks|sectors?|themes?|goal|tax)\b/i;
/** A name with a capital inside the question. One that Lyra did not know is still another company, never the one before. */
const A_NAME = /\S\s+(?!I\b)[A-Z][a-z]/;
const FIGURES = 'scores?|rsi|macd|volume|price|move|momentum|trend|signal|status|debts?|cash|revenue|sales|earnings|profits?|margins?|results?|fundamentals?|valuation|dividends?|insiders?|filings?|news|risks?|chart|peers?';
const OPENING = String.raw`^\s*(?:(?:and|also|so|but|ok|okay)\s+)*`;
/** "And the score?", "what about debt?": no word stands for the company, so only a question about one of these is still about it. */
const A_FIGURE_NEXT = new RegExp(String.raw`^\s*(?:and|also|what about|how about)\s+(?:(?:the|any|on|for|what about|how about)\s+)*(?:latest |last |recent )?(?:${FIGURES})\b`, 'i');
/** "The price of gold", "news about rivian": the figure is something else's. */
const A_FIGURE_OF_ANOTHER = new RegExp(String.raw`\b(?:${FIGURES})\s+(?:of|for|about|in|on)\s+(?!(?:${POINTERS})\b)\w`, 'i');
/** The word a question opens on: "what about RIVIAN and its debt?", "is GOLD cheaper than it?". */
const OPENS_ON = new RegExp(String.raw`${OPENING}(?:(?:what|how) about|tell me about|(?:how|what|where|when|why)(?: is|'s| are| was| were| has| have| did| does| do| will)|is|are|was|were|does|do|did|has|have|will)\s+(?:(?:the|a|an|any)\s+)?(?:latest |last |recent )?([a-z][\w.&-]*)`, 'i');
/** Words that open a question without being what it is about. Any other word there may be a company Lyra does not know. */
const OPENS_ON_IT = new RegExp(String.raw`^(?:${FIGURES}|its?|they|theirs?|them|that|this|company|stock|same|there|i|you|we|now|today|people|anyone|analysts?|investors?|traders?|managers?|funds?|driver|reason|cause|outlook|difference|chance|best|worst|main|biggest|good|bad|big|great|right|wrong|moved?|happened|\w+ing)$`, 'i');

/** "And bitcoin, is it up?". */
const SET_APART = /^\s*(?:and|also|but)\s+(?:the\s+)?([a-z][\w.&-]*),/i;

function stillAboutIt(question: string): boolean {
  const at = question.search(STANDS_FOR_IT);
  const before = at < 0 ? question : question.slice(0, at);
  const opensOn = (question.match(SET_APART) ?? question.match(OPENS_ON))?.[1];
  return (at >= 0 || A_FIGURE_NEXT.test(question))
    && !ANOTHER_SUBJECT.test(before) && !A_NAME.test(before) && !A_FIGURE_OF_ANOTHER.test(before)
    && (opensOn === undefined || OPENS_ON_IT.test(opensOn));
}

/**
 * The companies a question that names none is still about: "What is Nvidia's RSI?", then "and what is its score?".
 * Empty when it names one itself or speaks of something else first ("and my portfolio?", "what moved the market, and
 * why did it fall?"). "Does it beat the market?" speaks of the company first. The search back stops at a change of
 * subject. Stricter than a follow-up read for a model, which sees every question: here the figures printed are the answer.
 */
export function pointedAt(questions: readonly string[], names: (question: string) => readonly string[]): string[] {
  if (names(questions.at(-1) ?? '').length > 0) return [];
  for (let at = questions.length - 1; at > 0 && stillAboutIt(questions[at]!); at -= 1) {
    const earlier = names(questions[at - 1]!);
    if (earlier.length > 0) return [...earlier];
  }
  return [];
}

/** The newest question sets what it names beside something: "compare it with AMD", "vs AMD?", "how does AMD stack up?". */
const SETS_BESIDE = /\bcompar(?:e|es|ed|ing|ison)\b|\bvs\b|\bversus\b|\bside by side\b|\bstacks? up\b|\bagainst\b/i;
/** The same, said with a word that points back: "is AMD cheaper than it?", "AMD or that one?". "Than it was" points at no company. */
const BESIDE_IT = /\b(?:than|or) (?:it|them|that one|the other one)\b(?! (?:was|is|did|does|used|had|has|were|are|will|would|can|could|might|should)\b)/i;
/** What a company is set beside when it is not another company: its peers, its sector, the market, its own past, what was expected of it. */
const NOT_A_COMPANY = /\b(?:peers?|rivals?|competitors?|sector|industry|market|index|benchmark|average|median|the rest|others|theme|s&p|nasdaq|asx|years?|quarters?|months?|weeks?|over time|history|historical|previous|prior|past|own|expectations?|estimates?|guidance|forecasts?|consensus|targets?)\b/i;

/**
 * The companies named earlier that the newest question sets its own company beside, in the order they were named.
 * "Tell me about Nvidia", then "compare it with Dell": the answer needs Nvidia too, and the newest question names
 * Dell alone. Empty unless the newest question names one company and sets it beside another it does not name. The
 * earlier company is the last one named, found back through questions that point back, as a follow-up is. A change
 * of subject on the way stops the search. `names` gives the companies one question names.
 */
export function setBeside(questions: readonly string[], names: (question: string) => readonly string[]): string[] {
  const newest = questions.at(-1) ?? '';
  const current = names(newest);
  if (current.length !== 1 || !(BESIDE_IT.test(newest) || (SETS_BESIDE.test(newest) && !NOT_A_COMPANY.test(newest)))) return [];
  for (let at = questions.length - 2; at >= 0; at -= 1) {
    const earlier = names(questions[at]!);
    if (earlier.length > 0) return earlier.filter((symbol) => !current.includes(symbol));
    if (!POINTS_BACK.test(questions[at]!)) break;
  }
  return [];
}
