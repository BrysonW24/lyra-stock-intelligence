/**
 * Repair a count of the scan's watchlist setups that contradicts the count the model was given, in digits or in words.
 * The strong setups have the same check (strong-setup-claims.ts). This one does not wait for a question about them: the
 * wrong count that led to it came in an answer to "How is my portfolio doing?" (27 December 2026).
 *
 * It reads only a sentence that counts the whole scan: "There are four watchlist setups", "four more are watchlist
 * setups", "Watchlist setups: 4". A count of a part ("two watchlist setups in uranium", "Uranium has one watchlist setup")
 * or of another day is left alone. When it is not clear whose count it is, the sentence stays: a true line must not be lost.
 *
 * Only the count is rewritten. Another claim joined to it is kept as it was written: what stands before or after a
 * "but", and a clause after the count that opens with "and", "so" or "while" ("... and HLDN leads them at 82").
 * Joined words are kept only while they can still be true once the number changes (`turnsFalse`); when they cannot,
 * the count stands alone.
 */
import { strongSetupsFromGrounding } from '@/lib/ai/strong-setup-claims';

/** The count as a model is given it. Null when it was given none. */
export function watchlistSetupsFromGrounding(system: string): number | null {
  const line = /^WATCHLIST SETUPS: (\d+) on the scan\b/m.exec(system);
  return line ? Number(line[1]) : null;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const NUMBER = String.raw`(?<count>\d{1,3}|no|${WORDS.join('|')})`;
const KIND = String.raw`watch[- ]?list setup`;
const NAMES = String.raw`(?:names?|stocks?|companies)`;
const SCAN = String.raw`(?:the |today's |this |lyra's )?(?:latest |current |whole )?(?:scan|radar)`;

const COUNTS: readonly RegExp[] = [
  // "There are four watchlist setups", "the scan has only 2 watchlist setups", "2 strong setups and 5 watchlist setups"
  new RegExp(String.raw`(?:\b(?:there(?: are| is|'s)|has|have|holds?|shows?|lists?|counts?|flags?|see)|\bstrong setups?(?: \([^)]*\))?,?(?: and| plus)?) (?:(?:only|just|currently|now|a total of|also) )*${NUMBER} (?<more>(?:more|other|further|additional) )?${KIND}(?<plural>s?)\b(?<after>[^,;:.()!?]*)`, 'i'),
  // "four more are watchlist setups", "4 names are rated watchlist setups"
  new RegExp(String.raw`\b${NUMBER} (?:(?<more>more|others?)(?: ${NAMES})?|${NAMES}) (?:are|is) (?:(?:currently|now|only|just) )?(?:(?:rated|flagged as|marked as|listed as|classed as) )?${KIND}(?<plural>s?)\b(?<after>[^,;:.()!?]*)`, 'i'),
  // "Watchlist setups: 4", "Watchlist setups (4)"
  new RegExp(String.raw`\b${KIND}(?<plural>s) ?(?::|\(|=) ?${NUMBER}(?= ?(?:$|[),;:(!?]|\.(?!\d)|${NAMES}\b))(?<after>)`, 'i'),
];

/** Said of the whole scan, so it does not make the count a part of it. */
const OF_THE_WHOLE = new RegExp(String.raw`\b(?:on|in|at|from|across) ${SCAN}\b(?!'s)|\b(?:right now|today|in total|in all|as well|too|now)\b`, 'gi');
/** An opening that makes the count a part, or another day's: "In uranium, ...", "Last week there were ...". */
const OPENS_NARROWER = /^\W*(?:in|among|within|across|for|from|of|under|over|outside|last|yesterday|earlier|on|looking at|as for|when it comes to)\b/i;
const NOT_THE_SCAN = /\b(?:your|my|our|prime|was|were|had)\b/i;

/** The verbs that give a count to what stands before them: "Uranium has one". */
const OWNS = String.raw`(?:has|have|holds?|shows?|lists?|counts?|flags?|see)`;
/** The scan, or Lyra reading it, as that owner. "The uranium part of the scan" and "the scan of uranium names" are not. */
const SCAN_OWNS = new RegExp(String.raw`(?:^\W*|(?<!\b(?:of|in|on|from|within|for|under|outside) (?:the |today's |this |lyra's )?(?:latest |current |whole )?)\b(?:scan|radar|engine)(?: of (?:all )?\d+(?: ${NAMES})?)?|\b(?:lyra|i|we)(?: can|'ll| will)?|\byou(?: can|'ll| will)(?= see$))(?: (?:itself|also|still|only|just|currently))* ?${OWNS}$`, 'i');
/** A label right before the count: "Uranium: there is one". One about the scan or the setups names no part. */
const LABEL = /(?:^|[.!?])\W*((?:[\w&'-]+ ?){1,4})(?::| [-\u2013])\s*$/;
const SCAN_LABEL = /\b(?:scan|radar|lyra|signals?|setups?|counts?|total|summary|overall|short|here|see|answer)\b/i;

/** True when the words before the count give it to something other than the scan. */
function countsAPart(before: string, said: string): boolean {
  const label = LABEL.exec(before)?.[1];
  if (label && !SCAN_LABEL.test(label)) return true;
  // "Uranium watchlist setups: 1", "ASX watchlist setups (1)"
  if (/^watch/i.test(said)) return !/(?:^|[^\w\s]\s*|\b(?:and|of|total|(?:scan|radar|lyra)'s)\s+)$/i.test(before);
  if (/^there\b/i.test(said)) return false;
  // The nearest verb says whose it is: "Rates have risen, and the scan has four".
  const upTo = before + said;
  const verb = [...upTo.matchAll(new RegExp(String.raw`\b${OWNS}\b`, 'gi'))].filter(({ index }) => index <= before.length).at(-1);
  return verb !== undefined && !SCAN_OWNS.test(upTo.slice(0, verb.index + verb[0].length).replace(OF_THE_WHOLE, ' ').replace(/\s+/g, ' '));
}

const numberOf = (count: string): number => {
  const word = count.toLowerCase();
  return word === 'no' ? 0 : WORDS.includes(word) ? WORDS.indexOf(word) : Number(count);
};
const setups = (count: number, kind: string): string => `${count === 0 ? 'no' : count} ${kind} ${count === 1 ? 'setup' : 'setups'}`;

/**
 * When this part of a sentence counts the scan's watchlist setups and gets it wrong: the count it said, and the
 * clause joined to the count with "and", "but", "so" or "while", which is another claim and is kept ('' when there
 * is none to keep). Null when the part has no wrong count of the scan.
 */
function miscounts(part: string, truth: number): { said: number; joined: string } | null {
  for (const shape of COUNTS) {
    const said = shape.exec(part);
    if (!said?.groups) continue;
    const { count = '', more, plural, after = '' } = said.groups;
    const before = part.slice(0, said.index).replace(OF_THE_WHOLE, ' ');
    if (OPENS_NARROWER.test(before) || NOT_THE_SCAN.test(part)) continue;
    // "Four more" is wrong of any part when the whole scan has three.
    if (!more && countsAPart(before, said[0])) continue;
    // Whatever else follows the count says which of them it means: "with improving scores", "in uranium", "that rose".
    if (!/^\s*(?:(?:and|but|so|while)\b.*)?$/i.test(after.replace(OF_THE_WHOLE, ' '))) continue;
    // "HLDN has no watchlist setup" is about one stock.
    if (/^no$/i.test(count) && !plural) continue;
    // "Two more" may leave out the ones already named, so it is wrong only when it is too many.
    const wrong = numberOf(count);
    if (more ? wrong > truth : wrong !== truth) return { said: wrong, joined: joined(after, part.slice(said.index + said[0].length), wrong, truth) };
  }
  return null;
}

/**
 * The claim joined to a count, when it runs to the end of the sentence with nothing else in between: "and HLDN leads
 * them at 82.5". A clause that goes on past a comma or a colon may be a list of the wrong count's names, so it is not
 * kept, and the sentence is the count alone as it was before.
 *
 * Neither is a clause that counts setups itself, which would leave the answer with two counts ("and five strong
 * setups" after the scan's own strong count, "and two strong ones"), nor one that opens by leaning on the wrong
 * count ("and both are uranium names", "and all four rose"). A reader's finding, 1 January 2027.
 */
const COUNTS_SETUPS = /\bsetups?\b|\b(?:strong|prime|watchlist|weakening)\b|\bones\b/i;
const LEANS_ON_THE_COUNT = /^(?:and|but|so|while)\s+(?:both|all|each|every|either|neither|none|the (?:two|three|four|five|six|seven|eight|nine|ten|\d+))\b/i;

/** The wrong count named again, anywhere in the joined words: "only one of the four", "all four fell", "they both rose". */
const NAMES_A_COUNT = new RegExp(String.raw`\bboth\b|\b(?:all|the|these|those) (?:${WORDS.slice(2).join('|')}|\d{1,2}\b(?![.%]))\b`, 'i');

/**
 * Joined words that can turn false once the number changes (a reader's finding, 1 January 2027). With none or one
 * on either side of the change they speak of a "them" that is not there, or of one as many: "no watchlist setups and
 * HLDN leads them", "1 watchlist setup and they both rose", "3 watchlist setups so there is nothing to look at". And
 * words that name the wrong count again would leave two counts: "3 watchlist setups, but only one of the four is
 * strong". One test for the clause after the count and for what follows a "but".
 */
function turnsFalse(words: string, said: number, truth: number): boolean {
  return said <= 1 || truth <= 1 || NAMES_A_COUNT.test(words);
}

function joined(after: string, rest: string, said: number, truth: number): string {
  const from = after.search(/\b(?:and|but|so|while)\b/i);
  const end = /^((?:\.\d+)?)[.!?]*\s*$/.exec(rest);
  if (from < 0 || !end) return '';
  const clause = (after.slice(from) + end[1]).trim();
  return COUNTS_SETUPS.test(clause) || LEANS_ON_THE_COUNT.test(clause) || turnsFalse(clause, said, truth) ? '' : clause;
}

export function guardWatchlistSetupClaims(text: string, system: string): { text: string; corrected: boolean } {
  const truth = watchlistSetupsFromGrounding(system);
  if (truth === null) return { text, corrected: false };
  let corrected = false;
  // A full stop inside a figure does not end a sentence: "a score of 82.5". Every character lands in a piece, so a line
  // with no full stop (a row of a list) is kept.
  const pieces = text.match(/(?:[^.!?\n]|\.(?=\d))+[.!?]*|\n+|[.!?]+/g) ?? [text];
  const out = pieces.map((sentence) => {
    const plain = sentence.replace(/[*_`]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u00a0\u202f]/g, ' ');
    // What stands before the last "but" is another claim, and is kept: "I can't see your holdings, but the scan has ...".
    const but = plain.search(/\bbut\b(?!.*\bbut\b)/i);
    const kept = but < 0 ? '' : plain.slice(0, but + 4);
    const after = miscounts(plain.slice(kept.length), truth);
    // The count can stand before the "but" too: "There are four watchlist setups, but none of them is strong."
    const ahead = after === null && but > 0 ? miscounts(plain.slice(0, but), truth) : null;
    if (after === null && ahead === null) return sentence;
    corrected = true;
    const strong = /\bstrong setups?\b/i.test(plain) ? strongSetupsFromGrounding(system) : null;
    const counted = strong
      ? `he scan has ${setups(strong.length, 'strong')}${strong.length ? ` (${strong.join(', ')})` : ''} and ${setups(truth, 'watchlist')}`
      : `he scan has ${setups(truth, 'watchlist')}`;
    const lead = /^\s*(?:[-*\u2022]\s+)?/.exec(sentence)?.[0] ?? '';
    if (after === null && ahead) {
      // What follows the "but" is kept on the same test as a clause joined to the count; failing it, the count stands alone.
      const butHalf = plain.slice(but).trimStart();
      const counts = `${lead}T${counted}${ahead.joined ? ` ${ahead.joined}` : ''}`;
      return turnsFalse(butHalf, ahead.said, truth) ? `${counts}.` : `${counts}, ${butHalf}`;
    }
    const rest = `${counted}${after?.joined ? ` ${after.joined}` : ''}.`;
    return kept ? `${kept}t${rest}` : `${lead}T${rest}`;
  });
  return { text: out.join(''), corrected };
}
