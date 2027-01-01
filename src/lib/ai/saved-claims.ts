/**
 * Lyra changes something only after the reader confirms it on a card, and that happens after the answer is written.
 * So an answer that says it logged, saved, set or sent something is false when it is read. The sentence is replaced
 * with the truth and the rest of the answer stays. An earlier card in the chat may have been confirmed, and an answer
 * cannot see that, so the words speak only for this answer. Orders have their own check (order-claims.ts), and so
 * does what is on the watchlist (watchlist-claims.ts).
 */
import { splitSentences } from '@/lib/sentences';

export const NOTHING_SAVED = 'This answer saved or sent nothing: Lyra changes something only after you confirm it on a card.';
export const NOT_SAVED_YET = 'Nothing is saved yet: confirm it on the card.';

const JUST = String.raw`(?:(?:now|just|already|also|successfully|gone ahead and|went ahead and) )*`;
const ME = String.raw`\bI(?:['’]ve| have)?`;
const I_DID = `${ME} ${JUST}`;
/** "Lyra has recorded 40 setups" is its own record, so said of Lyra the thing must be the reader's. */
const LYRA = String.raw`\bLyra(?: has)?`;
const LYRA_DID = `${LYRA} ${JUST}`;
const RECORD = String.raw`(?:trade|buy|sale(?!s)|purchase|holding|position|parcel|note|alert|reminder|goal|limit|risk (?:level|comfort)|settings?|profile|preferences?)s?`;
/**
 * "It has been added to the S&P 500" and "I've noted that its debt is due in March" are about a company. So without
 * "your", the claim must stop there, turn to the reader, or go on to a place of the reader's own.
 */
const YOUR_PLACE = String.raw`(?:to|in|into|on|onto|from) your\b`;
const THE_READERS = String.raw`(?=(?: (?:now|too|down|already|successfully))?(?:\s*[.!]?\s*$| for you\b)| ${YOUR_PLACE}|,? (?:and|so) (?:you|I|Lyra)\b)`;
/** Nobody's own trade is in millions: "the sale has been recorded at US$1.2 billion" is a company's. A reader's goal can be. */
const NOT_MILLIONS = String.raw`(?![\d.,]*(?: ?(?:million|billion|trillion)|(?:m|bn|b)\b))`;
const NOT_BILLIONS = String.raw`(?![\d.,]*(?: ?(?:billion|trillion)|bn?\b))`;
const amount = (own: string): string => String.raw`(?=:? (?:(?:of|for|from) )?(?:(?:US|A)?\$)?\d${own})`;
const SAVED_AS = String.raw`(?= as (?:an?|your) ${RECORD}\b)`;
const newValue = (own: string): string => String.raw`(?= (?:to|at|from) (?:(?:US|A)?\$?\d${own}|(?:cautious|conservative|balanced|bold|aggressive|experimental)\b))`;
/** "a purchase by three insiders", "a note below": in the answer or the news, not in the reader's account. */
const NOT_THEIRS = String.raw`(?! (?:by|in|from|below|above|about|here)\b)`;
const A = '(?:a|an)';
const WORDS = String.raw`(?:[\w$.,&-]+ ){0,4}?`;
/** "The insider buy of 10,000 shares" is somebody else's. */
const NOT_INSIDERS = String.raw`(?! (?:[\w$.,&-]+ ){0,3}?(?:insider|director)s?\b)`;
const OURS = '(?:alert|reminder)s?';
const THING = [
  String.raw`(?:the|that|this)${NOT_INSIDERS} ${WORDS}(?:trade|buy)s?\b${amount(NOT_MILLIONS)}`,
  String.raw`(?:the|that|this) ${WORDS}goals?\b(?:${amount(NOT_BILLIONS)}|${newValue(NOT_BILLIONS)})`,
  String.raw`(?:the|that|this|those|these|an?|your) ${WORDS}${OURS}\b`,
  String.raw`(?:it|this|that|them|these|those)\b(?:${THE_READERS}|${newValue(NOT_BILLIONS)}|${SAVED_AS})`,
  String.raw`(?:the|that|this) ${WORDS}${RECORD}\b(?:${THE_READERS}|${newValue(NOT_MILLIONS)})`,
  String.raw`${A}${NOT_INSIDERS} ${WORDS}${RECORD}\b${NOT_THEIRS}`,
  String.raw`your ${WORDS}${RECORD}\b`,
].join('|');
const YOUR_THING = String.raw`your (?:[\w$.,&-]+ ){0,4}?${RECORD}\b`;
const PLACE = String.raw`(?:to|in|into|on|onto|from) (?:your|the) (?:\w+ )?(?:portfolio|holdings|watch ?list|journal|trade log|log|notes|account|calendar|alerts)\b`;
const KEPT = '(?:logged|recorded|saved|added|noted|updated|removed|deleted|stored)';
const SET_UP = '(?:set(?: up)?|created)';
/** "for 20 shares", "on HLDN": what stands between the thing and what was done to it. */
const OF_IT = '(?: (?:of|for|on|in|at) [^,;:!?]{1,40}?)?';

/** Lyra said to have done it. */
const DID_IT = [
  // "I've logged 20 HLDN at $41", "I logged your buy".
  new RegExp(String.raw`${I_DID}logged\b`, 'i'),
  new RegExp(String.raw`${I_DID}(?:${KEPT}|created|turned (?:on|off)) (?:${THING}|[^,;:.!?]{1,40}? ${PLACE})`, 'i'),
  new RegExp(String.raw`${LYRA_DID}(?:${KEPT}|${SET_UP}) ${YOUR_THING}`, 'i'),
  // "I set" alone can be a habit or a question, so setting needs "have" or "just".
  new RegExp(String.raw`\bI(?:['’]ve ${JUST}| have ${JUST}| (?:(?:just|now|already) )+)(?:set|changed|switched)(?: up)? (?:you to\b|(?:it|this|that|them|these|those)\b(?! (?:for last|out|aside|against|beside|apart))|${THING})`, 'i'),
  new RegExp(String.raw`${I_DID}(?:sent|emailed|messaged|forwarded|reported) (?:(?:it|this|that)\b(?:${THE_READERS}|(?= to\b))|you (?:an?|the) (?:email|message|reminder|alert)\b|(?:your|the|an?) (?:\w+ )?(?:feedback|message|email|report|question|reminder|alert)\b)`, 'i'),
];
/** The thing said to be done: "Your trade has been logged", "Your alert is now set". A bare "is" is how things work. */
const DONE_OF_IT = String.raw`(?:(?:has|have) (?:(?:now|just|already|also|successfully) )*been (?:(?:now|just|already|successfully) )*|(?:is|are) (?:(?:now|already|successfully|all) )+)`;
const NEW_THING = '(?:trade|buy|sale|purchase|note|alert|reminder)';
/** "Your alerts are set on the Alerts page", "The alert is set off by a 5% fall": how an alert works, not that one was made. */
const HOW_IT_WORKS = String.raw`(?! (?:up|off|by|when|each|every|only|in|from|on (?:the|your|this)|to (?![^.!?]*\d))\b)`;
const IT_IS_DONE = [
  new RegExp(String.raw`\b(?:the|that|this|your) ${WORDS}${OURS}${OF_IT} (?:${DONE_OF_IT}(?:${KEPT}|${SET_UP})\b(?! (?:off|by|when)\b)|(?:is|are|was|were) (?:${KEPT}|${SET_UP})\b${HOW_IT_WORKS})`, 'i'),
  new RegExp(String.raw`^(?![-*•\d])\W*${OURS} (?:${KEPT}|${SET_UP})\b${HOW_IT_WORKS}`, 'i'),
  new RegExp(String.raw`\b(?:the|that|this) ${WORDS}(?:trade|buy|sale)${OF_IT} ${DONE_OF_IT}(?:${KEPT}|${SET_UP})(?:${newValue(NOT_MILLIONS)})`, 'i'),
  new RegExp(String.raw`\b${YOUR_THING}${OF_IT} ${DONE_OF_IT}(?:${KEPT}|${SET_UP})\b`, 'i'),
  new RegExp(String.raw`\b(?:the|that|this) (?:[\w$.,&-]+ ){0,4}?${RECORD}${OF_IT} ${DONE_OF_IT}(?:${KEPT}|${SET_UP})${THE_READERS}`, 'i'),
  new RegExp(String.raw`\b(?:it|that|this) ${DONE_OF_IT}(?:${KEPT}|set)${THE_READERS}`, 'i'),
  new RegExp(String.raw`\b(?:it|that)(?:['’]s| is) (?:(?:all|now|already) )?(?:logged|recorded|saved|added|set)(?=\s*[.!]?\s*$)`, 'i'),
  new RegExp(String.raw`\b(?:it|that)['’]s (?:(?:now|just|already) )?been (?:${KEPT}|set)${THE_READERS}`, 'i'),
  // "Your limit is set at 20%" is their profile, so a bare "is" or "was" counts only for these, with nothing after it.
  new RegExp(String.raw`\byour ${WORDS}${NEW_THING} (?:is|was) (?:${KEPT}|${SET_UP})(?=\s*[.!]?\s*$)`, 'i'),
  // "Trade logged." A list row is a record being read out.
  new RegExp(String.raw`^(?![-*•\d])\W*${NEW_THING} (?:${KEPT}|${SET_UP})(?=\s*[.!]?\s*$)`, 'i'),
];
/** The whole statement: "Done.", "Logged: 20 HLDN at $41", "All set!". A list row is a record being read out. */
const BARE = /^(?![-*•\d])\W*(?:all )?(?:done|logged|saved|added|recorded)(?=\s*[.!]?\s*$|\s*[!:,]\s|\s+-\s)|^\W*all set(?=\s*[.!]?\s*$)/i;

/** Up to and including the claim: a condition, a denial, or somebody else's words. */
const LEAVE = /\b(?:not|never|nothing|no|none|if|once|when|whenever|whether|until|unless|after|before|as soon as|would|could|can|will|cannot|you(?:['’]ve| have)? (?:said|say|told|asked|mentioned|wrote)|say|type|write|send (?:it|this)|example|(?:check|see|sure|verify) (?:that )?(?:your|the|it))\b|n['’]t\b/i;
const OPENERS = /\bI(?: can|['’]m (?:happy|pleased|glad) to| am (?:happy|pleased|glad) to) (?:now )?(?:confirm|say|tell you|report)(?: that)?\b|\bno (?:problem|worries)\b|\bas you (?:asked|said)\b/gi;
/** After the claim, still waiting on the reader: "it has been added once you confirm". "Once you asked" is not. */
const WAITS = /^[^.!?]*\b(?:once|when|after|until|as soon as|if) you (?:confirm|tap|press|click|sign in|agree|approve|say)\b/i;

/**
 * Replaces the first such sentence with the truth and drops any more. `card`: a confirm card goes under this answer.
 * `records`: the model was given the reader's own trade log and alerts, so "your trade has been logged" may be read
 * from there. Lyra saying it did it just now is never true, so that is checked either way.
 */
export function removeSavedClaims(text: string, { card, records }: { card: boolean; records: boolean }): { text: string; removed: boolean } {
  const claims = (sentence: string) => {
    const said = sentence.replace(/\*\*/g, '').replace(/["“][^"”]*["”]/g, ' ').replace(OPENERS, ' ').trim();
    if (/\?\s*$/.test(said)) return false;
    return [...DID_IT, ...(records ? [] : IT_IS_DONE), BARE].some((rule) => {
      const found = rule.exec(said);
      if (found === null) return false;
      const end = found.index + found[0].length;
      return !LEAVE.test(said.slice(0, end)) && !WAITS.test(said.slice(end));
    });
  };
  let removed = false;
  const lines = text.split('\n').map((line) => {
    const sentences = splitSentences(line);
    if (!sentences.some(claims)) return line;
    const kept = sentences.flatMap((sentence) => {
      if (!claims(sentence)) return [sentence];
      if (removed) return [];
      removed = true;
      return [`${/^- /.test(sentence) ? '- ' : ''}${card ? NOT_SAVED_YET : NOTHING_SAVED}`];
    });
    return kept.length > 0 ? kept.join(' ') : null;
  });
  return { text: removed ? lines.filter((line) => line !== null).join('\n') : text, removed };
}
