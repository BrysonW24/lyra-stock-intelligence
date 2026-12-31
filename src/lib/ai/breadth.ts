/**
 * How many names rose and fell is the read's own count, worked out by code (solo-read.ts: "43 closed
 * higher, 17 lower, 2 flat."). A sentence in an answer saying all, every, most or none of the names
 * rose or fell must agree with that count; when it does not, code puts the true sentence in its place.
 * The walk of 18 Dec on Solo: "saw all 62 scanned names move higher, with 43 up, 17 down and 2 flat".
 */
import { splitSentences } from '@/lib/ai/scan-basis';

/** Hyphens and minus signs that are not the plain hyphen: U+2010 hyphen, U+2011 non-breaking hyphen, U+2212 minus. */
const NOT_PLAIN = /[‐‑−]/g;

/** A plain hyphen for every hyphen-like sign, so "‑4.1%" reads, and is checked, as -4.1%. */
export function plainHyphens(text: string): string {
  return text.replace(NOT_PLAIN, '-');
}

export interface Breadth {
  up: number;
  down: number;
  flat: number;
}

/** The read's count from the grounding, or null when the model was given none. */
const DIRECTIONS = /\b(\d+) closed higher, (\d+) lower, (\d+) flat\b/;

export function breadthIn(context: string): Breadth | null {
  const m = DIRECTIONS.exec(context);
  return m ? { up: Number(m[1]), down: Number(m[2]), flat: Number(m[3]) } : null;
}

type Amount = 'all' | 'nearly-all' | 'most' | 'none';
type Side = 'up' | 'down';

const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** A written count at the start of a noun phrase, e.g. "six scanned" or "twenty-two measured". */
function wordsOfCount(words: string[]): number | undefined {
  const first = words[0] ?? '';
  const small = SMALL.indexOf(first);
  if (small >= 0) {
    words.shift();
    return small;
  }
  const [tens, unit] = first.split('-');
  const place = TENS.indexOf(tens!);
  if (place < 0 || first.split('-').length > 2) return undefined;
  const digit = SMALL.indexOf(unit ?? words[1] ?? '');
  const hasUnit = digit > 0 && digit < 10;
  if (unit !== undefined && !hasUnit) return undefined;
  words.splice(0, hasUnit && !unit ? 2 : 1);
  return (place + 2) * 10 + (hasUnit ? digit : 0);
}

const AMOUNT = String.raw`(all|every|each|nearly all|almost all|most|the majority|none|no)`;
const NOUN = String.raw`(?:names?|stocks?|tickers?|compan(?:y|ies)|shares?)`;
const VERB_UP = String.raw`rose|rise|rising|risen|higher|up|gained|gains?|advanced|climbed|green`;
const VERB_DOWN = String.raw`fell|fall|falling|fallen|lower|down|declined|dropped|slipped|red`;
/**
 * The amount, up to a few words of what it counts ("of the 62 scanned"), the names, then the first
 * direction word before any clause break. A scope between them ("in AI infrastructure", "your")
 * makes it a claim about a group, which the read's total does not decide.
 */
const CLAIM = new RegExp(
  String.raw`\b${AMOUNT}\b(?:\s+of)?(?:\s+the)?(?:\s+(\d+))?((?:\s+[a-z-]+){0,3}?)\s+${NOUN}\b([^.;:,]{0,40}?)\b(${VERB_UP}|${VERB_DOWN})\b`,
  'gi',
);
// Only an unqualified sentence. A portfolio, sector or threshold needs its own evidence.
const BARE_COUNT = /^\s*(\d+)\s+of\s+(\d+)\s+(rose|fell)[.!]?\s*$/i;
const MEASURED = new Set(['measured', 'comparable']);
/** Words that leave the group as the whole read: "the scanned names", "all tracked stocks", "covered names", "listed here". */
const NEUTRAL = new Set(['scanned', 'tracked', 'covered', 'listed', 'here', 'read']);

const SCOPE = /\b(?:in|on|from|among|within|your|my|our|these|those|that|this)\b/i;

function amountOf(word: string): Amount {
  const w = word.toLowerCase();
  if (w === 'none' || w === 'no') return 'none';
  if (w === 'nearly all' || w === 'almost all') return 'nearly-all';
  if (w === 'most' || w === 'the majority') return 'most';
  return 'all';
}

/** True when the claim agrees with the count. "Nearly all" is nine in ten or more. */
function holds(amount: Amount, side: Side, b: Breadth): boolean {
  const total = b.up + b.down + b.flat;
  const count = side === 'up' ? b.up : b.down;
  if (amount === 'all') return count === total;
  if (amount === 'none') return count === 0;
  if (amount === 'nearly-all') return count >= 0.9 * total;
  return count > total / 2;
}

interface Coverage {
  read: number;
  listed: number;
}

/** Accept only the coverage line immediately before this session's direction counts. */
function sessionCoverage(context: string): Coverage | undefined {
  const counts = DIRECTIONS.exec(context);
  if (!counts) return undefined;
  const line = /(?:\b(\d+) of (\d+) listed names read|\bPrices for (\d+) of the (\d+) names Lyra lists)\.\s*$/i.exec(context.slice(0, counts.index));
  if (!line) return undefined;
  const read = Number(line[1] ?? line[3]);
  const listed = Number(line[2] ?? line[4]);
  return read <= listed ? { read, listed } : undefined;
}

type Correction = 'listed' | 'read' | false;

function correctionFor(sentence: string, b: Breadth, coverage: Coverage | undefined): Correction {
  if (sentence.trimEnd().endsWith('?')) return false;
  const measured = b.up + b.down + b.flat;
  const comparable = /^\s*(\d+) of (\d+) (?:comparable|measured) (?:names|stocks|shares) (rose|fell)[.!]?\s*$/i.exec(sentence);
  if (comparable && Number(comparable[2]) === measured)
    return measured > 0 && Number(comparable[1]) === (comparable[3]!.toLowerCase() === 'rose' ? b.up : b.down) ? false : 'read';
  const allComparable = /^\s*Of the (\w+) (?:comparable|measured) (?:names|stocks|shares), all (rose|fell)[.!]?\s*$/i.exec(sentence);
  if (allComparable) {
    const n = /^\d+$/.test(allComparable[1]!) ? Number(allComparable[1]) : wordsOfCount(allComparable[1]!.toLowerCase().split('-'));
    if (n === measured) return measured > 0 && (allComparable[2]!.toLowerCase() === 'rose' ? b.up : b.down) === measured ? false : 'read';
  }
  const compared = /^\s*All (\d+) (?:names|stocks|shares) had a comparable move[.!]?\s*$/i.exec(sentence);
  if (compared && coverage && Number(compared[1]) === coverage.read)
    return measured === coverage.read ? false : 'read';
  const listedRead = /^\s*(?:Lyra )?read prices for all (\d+) listed (?:names|stocks|shares)[.!]?\s*$/i.exec(sentence);
  if (listedRead && coverage && Number(listedRead[1]) === coverage.listed)
    return coverage.read === coverage.listed ? false : 'listed';
  const count = BARE_COUNT.exec(sentence);
  if (count) {
    const total = Number(count[2]);
    const measured = b.up + b.down + b.flat;
    if (total === measured) {
      const actual = count[3]!.toLowerCase() === 'rose' ? b.up : b.down;
      return measured > 0 && Number(count[1]) === actual ? false : 'read';
    }
    // A denominator for the whole list or read includes names with no comparable move.
    // Other denominators may refer to a smaller group.
    if (total === coverage?.listed) return 'listed';
    if (total === coverage?.read) return 'read';
    return false;
  }
  let correction: Correction = false;
  for (const match of sentence.matchAll(CLAIM)) {
    const scope = claimCorrection(match, b, coverage);
    if (scope === 'listed') return scope;
    if (scope) correction = scope;
  }
  return correction;
}

function claimCorrection(match: RegExpMatchArray, b: Breadth, coverage: Coverage | undefined): Correction {
  const [, word, counted, before, between, verb] = match;
  // 'In the scan' still means the whole read. Preserve any other qualifier,
  // including an extra restriction such as 'in the scan from my portfolio'.
  const qualifiers = (between ?? '').replace(/\b(?:in|on|within|from) (?:the|this|today['’]s) scan\b/gi, '');
  if (SCOPE.test(before ?? '') || SCOPE.test(qualifiers)) return false;
  const words = (before ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const named = counted ? Number(counted) : wordsOfCount(words);
  const measuredOnly = words.some((w) => MEASURED.has(w));
  if (!words.every((w) => MEASURED.has(w) || NEUTRAL.has(w))) return false;
  // A sector or portfolio can move differently from the scan, even for listed stocks.
  const prefix = match.input?.slice(0, match.index) ?? '';
  const suffix = match.input?.slice((match.index ?? 0) + match[0].length) ?? '';
  if (/\b(?:holdings?|portfolio|watchlist|sector|industry)\s*[:,]?\s*$/i.test(prefix)) return false;
  if (/^\s+(?:in|on|within|among|from)\s+(?:(?:the|a|your|my|our)\s+)?(?:[\w-]+\s+){0,3}(?:sector|industry|holdings?|portfolio|watchlist)\b/i.test(suffix)) return false;
  // "No name closed more than 15% higher" describes a threshold, not participation.
  if (/[\d%]|\b(?:more|less|over|under|than)\b/i.test(between ?? '')) return false;

  const measured = b.up + b.down + b.flat;
  const wholeList = !measuredOnly && (words.includes('listed') || /\bLyra lists\b/i.test(between ?? ''));
  const total = measuredOnly ? measured : wholeList ? coverage?.listed : (coverage?.read ?? measured);
  // With no listing count, a direction count cannot establish what every listed name did.
  if (total === undefined) return 'listed';
  // An explicitly smaller group can move differently from the scan as a whole.
  if (named !== undefined && named < total && !wholeList) return false;
  const scope = wholeList ? 'listed' : 'read';
  if (!measured || total !== measured || (named !== undefined && named !== measured)) return scope;
  const side = new RegExp(`^(?:${VERB_UP})$`, 'i').test(verb!) ? 'up' : 'down';
  return holds(amountOf(word!), side, b) ? false : scope;
}

const NO_MOVES = 'No day moves were available for comparison.';

function directions({ up, down, flat }: Breadth): string {
  return `${up} rose, ${down} fell and ${flat} ${flat === 1 ? 'was' : 'were'} flat.`;
}

function listedSentence(b: Breadth, { read, listed }: Coverage): string {
  const measured = b.up + b.down + b.flat;
  if (measured > read) return breadthSentence(b);
  const prefix = `Lyra read ${read} of ${listed} listed ${listed === 1 ? 'stock' : 'stocks'}.`;
  const lines = [prefix];
  if (measured && measured < read) lines.push(`Only ${measured} had a comparable move.`);
  lines.push(measured ? directions(b) : NO_MOVES);
  return lines.join('\n');
}

/** Only use a scan count when the coverage line actually establishes it. */
export function breadthSentence(b: Breadth, read?: number): string {
  const measured = b.up + b.down + b.flat;
  if (!measured) return NO_MOVES;
  if (read !== undefined && read > measured) {
    return [`Of ${read} names read, ${measured} had a comparable move.`, directions(b)].join('\n');
  }
  const scope = read === measured ? 'scanned names' : 'names with comparable moves';
  return `Of ${measured} ${scope}, ${directions(b)}`;
}

/**
 * Each sentence whose claim about how many names rose or fell disagrees with the read's count is
 * replaced in place by the true sentence, said once. Without a count in the context nothing changes.
 */
export function checkBreadth(text: string, context: string): { text: string; corrected: number } {
  const b = breadthIn(context);
  if (!b) return { text, corrected: 0 };
  const coverage = sessionCoverage(context);
  const sentences = splitSentences(text).map((sentence) => ({ sentence, scope: correctionFor(sentence, b, coverage) }));
  const wrong = sentences.filter(({ scope }) => scope);
  if (wrong.length === 0) return { text, corrected: 0 };
  const truth = coverage && wrong.some(({ scope }) => scope === 'listed')
    ? listedSentence(b, coverage)
    : breadthSentence(b, coverage?.read);
  // Replace only the sentence we checked. The same words can end an earlier, scoped claim.
  const out = sentences
    .map((part) => {
      if (!part.scope) return part.sentence;
      if (part !== wrong[0] || text.includes(truth)) return '';
      return part.sentence.replace(part.sentence.trim(), truth);
    })
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return { text: out, corrected: wrong.length };
}
