/**
 * A read of one company gives a fact, what goes the other way and what to check next. The prompt asks for all
 * three; when an answer leaves one out, code adds it from the same stored evidence. No figure comes from a model.
 * Two or three companies read together get one line each for the other side, from the same evidence, and a company
 * Lyra holds nothing against is said to be a gap, never a good sign. Which company a sentence is about is read from
 * its ticker or the name people write, and a sentence with neither goes with the company named just before it.
 *
 * A read that opens with the score as it stands, and says no change in that sentence, gets the stored score change
 * put first. A question about the score itself keeps the score first.
 *
 * Left alone: a one-fact question, a refusal, and an answer that already has them.
 * Which side is "the other way" follows the scan: a score that fell is set beside what went right.
 * The lines never say the accounts back up the score or argue against it, since it reads price and volume only.
 */
import { accountsFromGrounding, DID_NOT, saysFailed } from '@/lib/ai/accounts-claims';
import { ALSO_CALLED, writtenNames } from '@/lib/ai/asked-names';
import { plainHyphens } from '@/lib/ai/breadth';
import { researchText, type CompanyResearch } from '@/lib/ai/company-research';
import { writtenDay } from '@/lib/local-day';
import { splitSentences } from '@/lib/sentences';
import type { HealthId } from '@/lib/sec/health';

export interface Side {
  symbol: string;
  /** The day's change in the scan, for an answer with no figure in it. */
  fact: string | null;
  /** How the score moved at the last comparable scan, or that it held steady: what a read opens with. */
  opens: string | null;
  /** Null when Lyra holds the score change and nothing that goes the other way. */
  against: { text: string; given: (sentences: string[]) => boolean } | null;
  next: string;
}

/** Every company read for one answer, when there are two or more: its sides, or null where Lyra holds nothing that goes the other way. */
export interface ComparedSides {
  /** `names` is what an answer may write for the company in place of its ticker. */
  compared: { symbol: string; side: Side | null; names?: readonly string[] }[];
}

export type Sides = Side | ComparedSides;

const WOULD_SHOW: Record<HealthId, string> = {
  profit: 'a profit',
  cash: 'more cash coming in than going out',
  debt: 'enough cash to cover its long-term debt',
  sales: 'its sales growing',
  shares: 'a steady share count',
};

/**
 * The sides of what was read, from what Lyra holds: one company's, or each company's when two or three were read.
 * For several, null when it holds nothing that goes the other way for any of them: a list of gaps alone is no answer.
 */
export function sidesOf(research: CompanyResearch[]): Sides | null {
  if (research.length === 1) return sideOf(research[0]!);
  const compared = research.map((entry) => ({
    symbol: entry.symbol,
    side: sideOf(entry),
    names: [...(entry.companyName ? writtenNames(entry.companyName) : []), ...(ALSO_CALLED[entry.symbol] ?? [])],
  }));
  return compared.some(({ side }) => side?.against) ? { compared } : null;
}

/**
 * A sentence that says the thing is not so: "does not face a real risk", "its sales did not grow". It has the words
 * of the other side in it and says the opposite, so it never counts as that side having been given. An answer that
 * gives the side and happens to hold one of these words gets the stored line as well: said twice, never left out.
 */
const DENIES = /\b(?:not|cannot|never|nor|neither|no|none|zero|nil|without)\b|n['\u2019]t\b/i;

const INSIDER_TITLE = 'SEC insider filings, read ';
/** The stored insider line opens with its counts: "34 sales in the last 90 days.", "2 purchases and 5 sales in the last 90 days.". */
const INSIDER_COUNTS = /^(?:(\d+) purchases? and )?(\d+) sales?\b/;
const SAYS_INSIDERS = /\b(?:insiders?|form 4)\b/i;
const SAYS_SOLD = /\b(?:sold|sales?|selling|sells?)\b/i;
/**
 * An executive, a director or an officer counts only with shares sold. "Its directors said sales grew 12%" is the
 * company's own sales, and read as the insider sales it left them out (a reader's finding, 1 January 2027).
 */
const AN_OFFICER_SOLD = /\b(?:executives?|directors?|officers?|CEO|CFO)\b[^.]{0,60}\b(?:(?:sold|selling|sells?)\b[^.]{0,30}\b(?:shares?|stock)|(?:share|stock) sales?)\b/i;
/** "No insider sales", "insiders did not sell": the words of the line, saying the opposite. */
const DENIES_SALES = /\b(?:no|not|never|without|zero)\b[^.]{0,24}\b(?:sales?|sold|selling|sell)\b|n['\u2019]t (?:sold|sell)\b/i;

/**
 * Insiders who sold more often than they bought: what goes the other way for a company whose accounts and theme
 * notes give nothing. Without it a company with 34 sales on file in 90 days was said to have nothing held against it
 * (live walk of 1 January 2027). The counts are the stored line's own, word for word, and no reason is given for a
 * sale because Lyra holds none.
 */
function insidersSold(symbol: string, lines: CompanyResearch['lines']): Pick<Side, 'against' | 'next'> | null {
  const line = lines.find((one) => one.title.startsWith(INSIDER_TITLE));
  const [, bought, sold] = INSIDER_COUNTS.exec(line?.detail ?? '') ?? [];
  if (!line || !sold || Number(sold) <= Number(bought ?? 0)) return null;
  const read = writtenDay(line.title.slice(INSIDER_TITLE.length));
  return {
    next: `Whether ${symbol}'s insiders are still selling in the next filings Lyra reads.`,
    against: {
      text: `${symbol}: SEC insider filings, read ${read}, show ${line.detail} Lyra holds the counts, not the reason for any sale.`,
      given: (sentences) => sentences.some((one) => ((SAYS_INSIDERS.test(one) && SAYS_SOLD.test(one)) || AN_OFFICER_SOLD.test(one)) && !DENIES_SALES.test(one)),
    },
  };
}

/** One company's two sides. Null when Lyra holds neither its score change nor anything that goes the other way. */
function sideOf(entry: CompanyResearch): Side | null {
  const { symbol, lines } = entry;
  const scan = lines.find((line) => line.title === 'Score changes');
  // "HLDN -9 points." or, when the change is split, "HLDN -9 points: Momentum -6, Price position -3.": the first figure is the whole change.
  const change = Number(/^\S+ ([+-]?\d+(?:\.\d+)?) points(?=[.:])/.exec(scan?.detail ?? '')?.[1] ?? NaN);
  const basis = scan?.more?.at(-1)?.replace(/\.$/, '');
  const fact = change && basis ? `${symbol}'s score ${change > 0 ? 'rose' : 'fell'} ${Math.abs(change)} ${Math.abs(change) === 1 ? 'point' : 'points'} (${basis}).` : null;
  const opens = fact ?? (change === 0 && basis ? `${symbol}'s score held steady (${basis}).` : null);
  const changeOnly = opens ? { symbol, fact, opens, against: null, next: '' } : null;

  const accounts = accountsFromGrounding(researchText([entry]))[0];
  const year = accounts && `the year to ${writtenDay(accounts.yearTo)}`;
  const nextAccounts = (shows: string) => `Whether ${symbol}'s next annual accounts show ${shows}.`;
  if (change < 0) {
    const sales = lines.find((line) => line.title.startsWith('SEC annual accounts, year to '))?.business;
    if (!sales || !/^Sales rose /.test(sales.change)) return changeOnly;
    return {
      symbol, fact, opens, next: nextAccounts('its sales still growing'),
      against: {
        text: `${symbol}: ${sales.change} Source: ${sales.source}.`,
        given: (sentences) => sentences.some((one) => /\b(?:sales|revenue)\b/i.test(one) && /\b(?:rose|grew|grow(?:s|ing|th)?|up|increased?|higher)\b/i.test(one) && !DENIES.test(one)),
      },
    };
  }
  if (accounts?.failed.length) {
    const { failed } = accounts;
    return {
      symbol, fact, opens, next: nextAccounts(WOULD_SHOW[failed[0]!]),
      against: {
        text: `In ${symbol}'s SEC annual accounts for ${year}, ${failed.map((id) => DID_NOT[id]).join(', and ')}.`,
        given: (sentences) => failed.every((id) => sentences.some((one) => saysFailed(id, one))),
      },
    };
  }
  const theme = lines.find((line) => line.title === 'What could weaken the theme');
  const notes = lines.find((line) => line.title.startsWith('Theme notes, '))?.title.slice('Theme notes, '.length);
  if (!theme || !notes) {
    const insiders = insidersSold(symbol, lines);
    return insiders ? { symbol, fact, opens, ...insiders } : changeOnly;
  }
  return {
    symbol, fact, opens, next: `Whether ${symbol}'s score holds at the next scan.`,
    against: {
      text: `Lyra's theme notes of ${notes} say what could weaken it: ${theme.detail}`,
      given: (sentences) => sentences.some((one) => /\b(?:risks?|weaken|threat|could (?:hurt|slow|stall|fall))\b/i.test(one) && !DENIES.test(one) && !/\b(?:little|low|minimal|negligible)\b/i.test(one)),
    },
  };
}

/** A question about the company as a whole. "What is its score?" and "When does it report?" want one fact. */
const BROAD = /\bhow(?:['’]s| is| are| has)\b.*\b(?:doing|going|looking|performing|tracking)\b|\btell me (?:more )?about\b|\bwalk me through\b|\bwhat do(?:es)? (?:you|lyra) (?:think|make|know|hold|have)\b|\bwhat(?:['’]s| is) (?:going on|happening|(?:your|the) (?:read|view|take))\b|\bwhat(?:['’]s| has)? changed\b|\bwhy (?:is|did|has|are|was)\b|\b(?:bull|bear) case\b|\bcase (?:for|against)\b|\b(?:strong|weak|risky)\b/i;
const REFUSES = /^(?:(?:sorry|unfortunately),? )?(?:but )?(?:I|Lyra)\b[^.]{0,20}?(?:\b(?:cannot|do not|does not|will not|unable)\b|n['’]t\b)/i;
const SAYS_NEXT = /\b(?:(?:to|worth) (?:check|watch)(?:ing)?|check next|watch for|next (?:annual |quarterly )?(?:report|results|accounts|quarter|earnings|scan|session|filing)|(?:would|could) (?:weaken|change) (?:this|that|the (?:read|picture|view)))\b/i;

/** A question that sets companies beside each other. */
const COMPARES = /\bcompar(?:e|es|ed|ing|ison)\b|\bvs\b|\bversus\b|\bside by side\b|\bstacks? up\b|\bdiffer(?:s|ence|ences)?\b|\bagainst\b/i;
/** Said of a compared company with nothing held against it, so its silence is not read as a pass. */
const NOTHING_HELD = ['Lyra holds nothing that goes the other way.', 'That is a gap in what it holds, not a good sign.'];

/**
 * A sentence said of every compared company at once. Never "neither": it denies, so "neither faces a real risk"
 * would read as each company's risk having been given, and its stored line would be left out.
 */
const OF_EVERY_ONE = /\b(?:both|each|all (?:two|three|of them)|every one of them)\b/i;
/** A sentence that sums up, or turns to the whole sector: "Overall, ...", "The sector's main risk is ...". It is no company's own. A row of a list under a company's heading is not read this way. */
const TURNS_AWAY = /^[\s*_#>]*(?:overall|in (?:summary|short|all|general)|taken together|to sum up|on balance|more broadly|across (?:the|this|that) (?:sector|industry|market|theme)|(?:the|this|that) (?:whole |wider |broader )?(?:sector|industry|market|theme))\b/i;

/** True when the sentence has the company in it: its ticker, or a name people write for it. A one-word name counts only with its capital, so "apple" the fruit and a price "target" are not companies. */
function names(sentence: string, { symbol, names: written = [] }: ComparedSides['compared'][number]): boolean {
  if (sentence.split(/[^A-Za-z0-9.]+/).some((word) => word.replace(/\.$/, '') === symbol)) return true;
  return written.some((name) => {
    const literal = name.replace(/[^A-Za-z0-9\s]/g, '\\$&');
    const found = new RegExp(`(?<![A-Za-z0-9])${literal}(?![A-Za-z0-9])`, 'i').exec(sentence);
    return Boolean(found && (/\s/.test(name) || /^[A-Z]/.test(found[0])));
  });
}

/**
 * Each compared company's sentences. A sentence with no company in it belongs to the one named just before it: an
 * answer names a company once, as a heading or an opening sentence, then writes "its sales grew" under that. After
 * a sentence that named two, the next one is nobody's, since "it" could be either. A sentence that sums up or turns
 * to the whole sector ends it too: what it says, and what follows with no company in it, is nobody's.
 */
function sentencesOfEach(compared: ComparedSides['compared'], sentences: string[]): Map<string, string[]> {
  const each = new Map<string, string[]>(compared.map(({ symbol }) => [symbol, []]));
  let last: string[] = [];
  for (const one of sentences) {
    const named = compared.filter((company) => names(one, company)).map(({ symbol }) => symbol);
    const every = named.length === 0 && OF_EVERY_ONE.test(one);
    if (named.length === 0 && !every && TURNS_AWAY.test(one)) last = [];
    for (const symbol of named.length ? named : every ? [...each.keys()] : last) each.get(symbol)!.push(one);
    if (named.length || every) last = named.length === 1 ? named : [];
  }
  return each;
}

/** Two or three companies: a line each for the other side the answer left out, then what to check next for each. */
function withEachSide(text: string, question: string, { compared }: ComparedSides, sentences: string[]): { text: string; added: string[] } {
  if (!BROAD.test(question) && !COMPARES.test(question)) return { text, added: [] };
  const about = sentencesOfEach(compared, sentences);
  const leftOut = compared.filter(({ symbol, side }) => side?.against && !side.against.given(about.get(symbol) ?? []));
  const other = leftOut.length === 0 ? [] : compared.flatMap(({ symbol, side }) => {
    const named = `${symbol}: `;
    if (!side?.against) return [`- ${named}${NOTHING_HELD.join(' ')}`];
    if (!leftOut.some((one) => one.symbol === symbol)) return [];
    return [`- ${side.against.text.startsWith(named) ? side.against.text : named + side.against.text}`];
  });
  const next = sentences.some((one) => SAYS_NEXT.test(one)) ? [] : compared.flatMap(({ side }) => (side?.against ? [`- ${side.next}`] : []));
  const lines = [...(other.length ? ['The other side:', ...other] : []), ...(next.length ? ['What to check next:', ...next] : [])];
  return lines.length
    ? { text: `${text.trimEnd()}\n\n${lines.join('\n')}`, added: [...(other.length ? ['other_side'] : []), ...(next.length ? ['next_check'] : [])] }
    : { text, added: [] };
}

/** The score as it stands: "scores 64", "a score of 64", "its score is 64", "64 out of 100". "Its score rose 9 to 64" is a change. */
const SCORE_LEVEL = /\bscor(?:es|ed|ing)(?: at)? \d|\bscore(?: \([^)]*\))?(?::| (?:is|was|of|at|sits at|stands at))? ?\d|\b\d+ ?(?:out of|\/) ?100\b/i;
/** A word that says something moved. "Up" and "down" count only with a figure after them. The Ask evals hold the same two patterns (eval/ask-score.ts). */
const CHANGE = /\b(?:rose|risen|rises|fell|fallen|falls|gained|lost|slipped|dropped|climbed|jumped|moved|changed?|unchanged|(?:up|down)(?: by)?(?= (?:about |around |almost |nearly |another |a further )?(?:US|A)?\$?\d)|higher|lower|grew|opened|restarted|reported|filed)\b/i;
/** A question about the score itself: the score comes first in its answer. */
const ASKS_THE_SCORE = /\bscor(?:e|es|ed|ing)\b/i;
/**
 * Another figure Lyra writes out of 100: a bottleneck score set by hand in one month, a conviction score, a theme's
 * momentum. The scan's change says nothing of those, so a sentence that names one is never led by it.
 */
const ANOTHER_SCORE = /\b(?:bottlenecks?|choke ?points?|tightest|conviction|by hand)\b|\bmomentum(?: of| is| at)? \d+ ?(?:out of|\/) ?100\b/i;
/** An answer that opens with a list row or a heading: a sentence put before it takes a line of its own. */
const OPENS_A_LIST = /^(?:[-*\u2022#]+|\d{1,2}[.)]) /;

/** Where the first sentence gives the score as it stands, and where it first says a change: -1 for either it does not have. */
function opening(text: string): { level: number; change: number; another: boolean } {
  const first = splitSentences(plainHyphens(text).replace(/\u2019/g, "'").replace(/[^\S\n]/g, ' ').replace(/[*_`]/g, ''))[0] ?? '';
  return { level: SCORE_LEVEL.exec(first)?.index ?? -1, change: CHANGE.exec(first)?.index ?? -1, another: ANOTHER_SCORE.test(first) };
}

/** Whether the first sentence gives the score as it stands before it says anything changed. */
export function opensWithScore(text: string): boolean {
  const { level, change } = opening(text);
  return level >= 0 && (change < 0 || change > level);
}

/** The stored score change, put before an answer whose first sentence gives the score and no change at all. */
function withChangeFirst(text: string, question: string, opens: string | null): { text: string; added: string[] } {
  const { level, change, another } = opening(text);
  if (!opens || ASKS_THE_SCORE.test(question) || level < 0 || change >= 0 || another) return { text, added: [] };
  const answer = text.trimStart();
  return { text: `${opens}${OPENS_A_LIST.test(answer) ? '\n\n' : ' '}${answer}`, added: ['change_first'] };
}

export function withBothSides(text: string, question: string, sides: Sides | null | undefined): { text: string; added: string[] } {
  if (!sides || !text.trim() || REFUSES.test(text.trim())) return { text, added: [] };
  const sentences = text.split('\n').flatMap((line) => splitSentences(line));
  if ('compared' in sides) return withEachSide(text, question, sides, sentences);
  const led = withChangeFirst(text, question, sides.opens);
  if (!sides.against || !BROAD.test(question)) return led;
  const lines: [string, string][] = [];
  if (sides.fact && !/\d/.test(text)) lines.push(['fact', `From the scan: ${sides.fact}`]);
  if (!sides.against.given(sentences)) lines.push(['other_side', `The other side: ${sides.against.text}`]);
  if (!sentences.some((one) => SAYS_NEXT.test(one))) lines.push(['next_check', `What to check next: ${sides.next}`]);
  return lines.length
    ? { text: `${led.text.trimEnd()}\n\n${lines.map(([, line]) => line).join('\n')}`, added: [...led.added, ...lines.map(([what]) => what)] }
    : led;
}
