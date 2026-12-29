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
const NOUN = String.raw`(?:names?|stocks?|tickers?|companies|shares)`;
const VERB_UP = String.raw`rose|rise|rising|risen|higher|up|gained|gains?|advanced|climbed|green`;
const VERB_DOWN = String.raw`fell|fall|falling|fallen|lower|down|declined|dropped|slipped|red`;
/**
 * The amount, up to a few words of what it counts ("of the 62 scanned"), the names, then the first
 * direction word before any clause break. A scope between them ("in AI infrastructure", "your")
 * makes it a claim about a group, which the read's total does not decide.
 */
const CLAIM = new RegExp(
  String.raw`\b${AMOUNT}\b(?:\s+of)?(?:\s+the)?(?:\s+(\d+))?((?:\s+[a-z-]+){0,3}?)\s+${NOUN}\b([^.;:,]{0,40}?)\b(${VERB_UP}|${VERB_DOWN})\b`,
  'i',
);
/** Words that leave the group as the whole read: "the scanned names", "all tracked stocks", "covered names", "listed here". */
const NEUTRAL = new Set(['scanned', 'tracked', 'covered', 'listed', 'here']);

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

/** Count only the reader's own session line. An unrelated number elsewhere in the answer is not a denominator. */
function readCount(context: string): number | undefined {
  const counts = DIRECTIONS.exec(context);
  if (!counts) return undefined;
  const line = /(?:\b(\d+) of \d+ listed names read|\bPrices for (\d+) of the \d+ names Lyra lists)\.\s*$/i.exec(context.slice(0, counts.index));
  return line ? Number(line[1] ?? line[2]) : undefined;
}

function contradicts(sentence: string, b: Breadth, read: number | undefined): boolean {
  const m = CLAIM.exec(sentence);
  if (!m) return false;
  const [, word, counted, before, between, verb] = m;
  if (SCOPE.test(before ?? '') || SCOPE.test(between ?? '')) return false;
  const words = (before ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const named = counted ? Number(counted) : wordsOfCount(words);
  const measuredOnly = words.includes('measured');
  if (!words.every((w) => w === 'measured' || NEUTRAL.has(w))) return false;
  // "No name closed more than 15% higher" describes a threshold, not participation.
  if (/[\d%]|\b(?:more|less|over|under|than)\b/i.test(between ?? '')) return false;

  const measured = b.up + b.down + b.flat;
  const total = measuredOnly ? measured : (read ?? measured);
  // Allow a smaller group. A claim larger than the observed population is unsupported.
  if (named !== undefined && named < total) return false;
  if (measured === 0 || total !== measured || (named !== undefined && named > measured)) return true;
  const side = new RegExp(`^(?:${VERB_UP})$`, 'i').test(verb!) ? 'up' : 'down';
  return !holds(amountOf(word!), side, b);
}

/** The true sentence, in code's words. */
export function breadthSentence(b: Breadth, read?: number): string {
  const measured = b.up + b.down + b.flat;
  if (!measured) return 'No day moves were available for comparison.';
  if (read !== undefined && read > measured) {
    return `Of ${read} names read, ${measured} had a comparable move. ${b.up} rose, ${b.down} fell and ${b.flat} ${b.flat === 1 ? 'was' : 'were'} flat.`;
  }
  const scope = read === measured ? 'scanned names' : 'names with comparable moves';
  return `Of ${measured} ${scope}, ${b.up} rose, ${b.down} fell and ${b.flat} ${b.flat === 1 ? 'was' : 'were'} flat.`;
}

/**
 * Each sentence whose claim about how many names rose or fell disagrees with the read's count is
 * replaced in place by the true sentence, said once. Without a count in the context nothing changes.
 */
export function checkBreadth(text: string, context: string): { text: string; corrected: number } {
  const b = breadthIn(context);
  if (!b) return { text, corrected: 0 };
  const read = readCount(context);
  const wrong = splitSentences(text).filter((sentence) => contradicts(sentence, b, read));
  if (wrong.length === 0) return { text, corrected: 0 };
  const truth = breadthSentence(b, read);
  const out = wrong
    .reduce((rest, sentence, index) => rest.replace(sentence.trim(), index === 0 && !text.includes(truth) ? truth : ''), text)
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return { text: out, corrected: wrong.length };
}
