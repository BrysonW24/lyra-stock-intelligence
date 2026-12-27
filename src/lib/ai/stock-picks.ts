/**
 * An answer that picks a stock for the reader. Lyra shows what it holds on a name and never chooses one.
 *
 * The shared advice rules (contracts/guardrails/advice.json) look for a trade being told, and "I would lean towards HLDN"
 * tells none. They also check text written from company news, where such words are someone else's, so this rule is Ask's own.
 */

/** A no before the words, in the same part of the sentence: "I can't say which I would pick". A comma or "but" ends it. */
const NOT_DENIED = String.raw`(?<!(?:\b(?:not(?! (?:only|just)\b)|no(?! doubt\b)|never|cannot|whether|nothing|none|nor|without)\b|n't\b)(?:(?!\bbut\b)[^.!?\n,;:])*)`;
const SURELY = String.raw`(?: (?:personally|probably|likely|still|certainly|definitely|clearly|easily|currently|arguably|rather|also|be))*`;
const MODEST = String.raw`(?:(?:own|personal|top|first|clear|obvious|current|single) )*`;
const BEST = String.raw`(?:best|better|most (?:promising|attractive|appealing|compelling))`;

/** Words in capitals that are not a stock. */
const NOT_A_TICKER = String.raw`(?!(?:RSI|MACD|SMA|EMA|ETF|SEC|CEO|CFO|IPO|GDP|EPS|CPI|RBA|USD|AUD|ASX|NYSE|AI|US|UK|EU|PE)\b)`;
const TICKER = String.raw`${NOT_A_TICKER}[A-Z][A-Z0-9]{1,5}(?:\.[A-Z]{1,3})?\b`;
/** A ticker, or a company's name: words in capitals that are not how a sentence about something else begins. */
const NAME = String.raw`(?:${TICKER}|(?!(?:This|That|These|Those|There|Here|What|Which|Each|One|None|Neither|Both|It|Its|The|Your|My|Lyra)\b)[A-Z][a-z]{2,}(?: [A-Z][a-z]+){0,2})`;
/** What a first-person pick can point at: a ticker, a company's name, or "the first one". */
const CHOSEN = new RegExp(String.raw`^\s*(?:\$?${TICKER}|[A-Z][a-z]+|(?:it(?! (?:that|if)\b)|both|(?:this|that)(?: one)?|the (?:first|second|third|last|former|latter|other|(?:[a-z]+ ){0,3}(?:one|name|stock|share|company|setup)))\b)`);

/** Each ends where the chosen name begins. */
const THEN_A_NAME: readonly RegExp[] = [
  // "I would lean towards HLDN", "I'd go with that one"
  new RegExp(String.raw`${NOT_DENIED}\bI(?:'d| would| might| could)${SURELY} (?:pick|choose|select|favou?r|back|prefer|buy|own|take|go (?:with|for)|opt for|invest in|(?:lean|inclined|drawn)(?: more)? (?:towards?|to))`, 'gi'),
  // "I'd put the $1,000 into HLDN"
  new RegExp(String.raw`${NOT_DENIED}\bI(?:'d| would)${SURELY} (?:put|place|invest|spend) (?:(?:it|that|this)(?: all)?|all|everything|(?:the|my|your|that) [^.!?\n;:]{1,24}|\$[\d,.]+) (?:in|into|on|towards?)\b`, 'gi'),
  // "I favour HLDN", "I'm leaning towards HLDN", "I'll go with HLDN"
  new RegExp(String.raw`${NOT_DENIED}\bI(?:${SURELY} (?:favou?r|prefer|lean (?:towards?|to))|(?:'m| am)${SURELY} (?:leaning|inclined|drawn) (?:towards?|to)|(?:'ll| will)${SURELY} go (?:with|for))`, 'gi'),
  // "My pick is HLDN", "The obvious choice would be HLDN"
  new RegExp(String.raw`${NOT_DENIED}\b(?:my|the) ${MODEST}(?:pick|favou?rite|choice|preference|bet)(?: (?:of|from|among) (?:these|those|them|the [a-z]+))?(?: (?:right now|today|here))?(?:(?: is| would be| has to be| goes to| would go to)${SURELY}|:)`, 'gi'),
];

const A_PICK: readonly RegExp[] = [
  // "HLDN would be my favourite", "HLDN is the one I would choose"
  new RegExp(String.raw`${NOT_DENIED}\b(?:is|would be|looks like|gets)${SURELY} (?:my ${MODEST}(?:pick|favou?rite|choice|preference|bet|vote)|the one I(?:'d| would)|the (?:obvious|clear|better|best|natural|standout) (?:pick|choice|option|bet))\b`, 'i'),
  // "HLDN looks the most promising", "HLDN is the best of the three"
  new RegExp(String.raw`${NOT_DENIED}\b${NAME}(?: is| looks| seems| appears| stands out as| would be)${SURELY} (?:the |my )?${BEST}(?=\s*(?:[.,!;:]|$)| (?:of|among|out of|one|name|stock|here|for you|right now|today)\b)`),
  // "The most attractive of them is HLDN"
  new RegExp(String.raw`${NOT_DENIED}\b[Tt]he ${BEST}(?: (?:one|name|stock|share|company|setup|pick|choice|option|bet|of|these|them|those|the|two|three|eight|on|scan|list|today|here|right|now|to|own|buy|hold|for|you|me))* (?:is|would be|looks like|has to be)${SURELY} ${NAME}(?!'s)`),
];

/** Without bold marks and curly signs, so "**My pick** is HLDN" reads as the plain words do. */
const plain = (text: string): string => text.replace(/[*_`]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[^\S\n]+/g, ' ');

/** True when an answer chooses a stock for the reader. */
export function picksAStock(answer: string): boolean {
  const text = plain(answer);
  return A_PICK.some((pick) => pick.test(text))
    || THEN_A_NAME.some((words) => [...text.matchAll(words)].some((match) => CHOSEN.test(text.slice(match.index + match[0].length))));
}
