/**
 * Repair a count of the scan's watchlist setups that contradicts the count the model was given, in digits or in words.
 * The strong setups have the same check (strong-setup-claims.ts). This one does not wait for a question about them: the
 * wrong count that led to it came in an answer to "How is my portfolio doing?" (27 December 2026).
 *
 * It reads only a sentence that counts the whole scan: "There are four watchlist setups", "four more are watchlist
 * setups", "Watchlist setups: 4". A count of a part ("two watchlist setups in uranium") or of another day is left alone.
 */
import { strongSetupsFromGrounding } from '@/lib/ai/strong-setup-claims';

/** The count as a model is given it. Null when it was given none. */
export function watchlistSetupsFromGrounding(system: string): number | null {
  const line = /^WATCHLIST SETUPS: (\d+) on the scan\b/m.exec(system);
  return line ? Number(line[1]) : null;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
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
const OF_THE_WHOLE = new RegExp(String.raw`\b(?:on|in|from|across) ${SCAN}\b|\b(?:right now|today|in total|in all|as well|too|now)\b`, 'gi');
/** An opening that makes the count a part, or another day's: "In uranium, ...", "Last week there were ...". */
const OPENS_NARROWER = /^\W*(?:in|among|within|across|for|from|of|under|over|outside|last|yesterday|earlier|on)\b/i;
const NOT_THE_SCAN = /\b(?:your|my|our|prime|was|were|had)\b/i;

const numberOf = (count: string): number => {
  const word = count.toLowerCase();
  return word === 'no' ? 0 : WORDS.includes(word) ? WORDS.indexOf(word) : Number(count);
};
const setups = (count: number, kind: string): string => `${count === 0 ? 'no' : count} ${kind} ${count === 1 ? 'setup' : 'setups'}`;

/** True when this part of a sentence counts the scan's watchlist setups and gets it wrong. */
function miscounts(part: string, truth: number): boolean {
  return COUNTS.some((shape) => {
    const said = shape.exec(part);
    if (!said?.groups) return false;
    const { count = '', more, plural, after = '' } = said.groups;
    const before = part.slice(0, said.index).replace(OF_THE_WHOLE, ' ');
    if (OPENS_NARROWER.test(before) || NOT_THE_SCAN.test(part)) return false;
    // Whatever else follows the count says which of them it means: "with improving scores", "in uranium", "that rose".
    if (!/^\s*(?:(?:and|but|so|while)\b.*)?$/i.test(after.replace(OF_THE_WHOLE, ' '))) return false;
    // "HLDN has no watchlist setup" is about one stock.
    if (/^no$/i.test(count) && !plural) return false;
    // "Two more" may leave out the ones already named, so it is wrong only when it is too many.
    return more ? numberOf(count) > truth : numberOf(count) !== truth;
  });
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
    if (!miscounts(plain.slice(kept.length), truth)) return sentence;
    corrected = true;
    const strong = /\bstrong setups?\b/i.test(plain) ? strongSetupsFromGrounding(system) : null;
    const counted = strong
      ? `he scan has ${setups(strong.length, 'strong')}${strong.length ? ` (${strong.join(', ')})` : ''} and ${setups(truth, 'watchlist')}.`
      : `he scan has ${setups(truth, 'watchlist')}.`;
    return kept ? `${kept}t${counted}` : `${/^\s*(?:[-*\u2022]\s+)?/.exec(sentence)?.[0] ?? ''}T${counted}`;
  });
  return { text: out.join(''), corrected };
}
