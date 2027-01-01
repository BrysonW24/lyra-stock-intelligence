/**
 * An answer that picks a stock for the reader. Lyra shows what it holds on a name and never chooses one.
 *
 * The shared advice rules (contracts/guardrails/advice.json) look for a trade being told, and "I would lean towards HLDN"
 * tells none. They also check text written from company news, where such words are someone else's, so this rule is Ask's own.
 *
 * A list of words cannot see every pick. It stops the plain ones, and leaves a fair comparison alone: a match here takes
 * the whole answer away from the reader, so "HLDN is the better of the two on score" must never be one.
 */
import { writtenNames } from '@/lib/ai/asked-names';
import { COMPANY_NAMES } from '@/lib/ticker-words';

/**
 * A no before the words, in the same part of the sentence: "I can't say which I would pick". A comma or "but" ends it.
 * Giving the question back is one too: "You asked if I would pick HLDN".
 */
const NOT_DENIED = String.raw`(?<!(?:\b(?:not(?! (?:only|just)\b)|no(?! doubt\b)|never|cannot|whether|nothing|none|nor|without|(?<!\bif you )ask(?:ed|ing) (?:me )?(?:if|which|what|who))\b|n't\b)(?:(?!\bbut\b)[^.!?\n,;:])*)`;
/** "if I would", "saying I would": the words are talked about, not said. */
const SAID = String.raw`(?<!\b(?:if|saying) )`;
/** "should I pick HLDN", "if I choose HLDN": a question or a condition. */
const STATED = String.raw`(?<!\b(?:should|shall|do|did|can|could|would|might|may|if|when|whether|why|how|saying) )`;
const SURELY = String.raw`(?: (?:personally|probably|likely|still|certainly|definitely|clearly|easily|currently|arguably|rather|also|really|simply|just|have to|be))*`;
const MODEST = String.raw`(?:(?:own|personal|top|first|clear|obvious|current|single) )*`;
const BEST = String.raw`(?:best|better|most (?:promising|attractive|appealing|compelling))`;

const either = (names: readonly string[]): string =>
  [...names].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)).join('|');

/** Words in capitals that are not a stock. */
const NOT_A_TICKER = String.raw`(?!(?:RSI|MACD|SMA|EMA|ATR|ETFS?|SEC|CEO|CFO|IPOS?|GDP|EPS|CPI|RBA|FED|USD|AUD|ASX|NYSE|NASDAQ|DOW|VIX|AI|IT|US|UK|EU|PE)\b)`;
const TICKER = String.raw`${NOT_A_TICKER}[A-Z][A-Z0-9]{1,5}(?:\.[A-Z]{1,3})?\b`;
/** The companies Lyra holds. "Energy" is a sector before it is Energy Fuels, so that one is known by its whole name. */
const HELD = [...new Set(COMPANY_NAMES.flatMap(writtenNames))].filter((name) => name !== 'Energy');
/** A ticker, or a company Lyra holds the name of. "Breadth", "Revenue" and "Health Care" are neither. */
const STOCK = String.raw`(?:${TICKER}|(?:${either(HELD)})\b)`;
/** Two or three words in capitals: a company Lyra holds no name for, once the words around it call it a stock. */
const TWO_WORDS = String.raw`(?!(?:Full View|Message Times|Yahoo Finance|This|That|These|Those|There|Here|What|Which|Each|One|None|Neither|Both|It|Its|The|Your|My|Lyra|Market|Small|Rising|New|Setup|Signal|Paper|Goal|Daily|Weekly|Health|Real|Consumer|Communication|Information)\b)[A-Z][a-z]+(?: [A-Z][a-z]+){1,2}\b`;
const ANY_NAME = String.raw`(?:${STOCK}|${TWO_WORDS})`;
/** "the first", "the second of the two": said alone. "The first lesson" and "the first of these lessons" are something else. */
const OF_THEM = String.raw`(?: of (?:them|(?:the|these|those)(?: (?:two|three|four|five|six|seven|eight|nine|ten))?(?: (?:names?|stocks?|shares|companies|setups))?))?`;
const SAID_ALONE = String.raw`(?! (?!(?:because|since|as|for|over|right|today|here|now|then|if|but|on|from|at|with|and(?! (?:first|second|third|last)\b))\b)[A-Za-z])`;
const THE_ONE = String.raw`the (?:(?:first|second|third|last|former|latter|other)\b${OF_THEM}${SAID_ALONE}|(?:[a-z]+ ){0,3}(?:one|name|stock|share|company|setup))`;

/** What Lyra measures. A name that is best on one of these is compared, not picked. */
const MEASURE = String.raw`(?:scores?|scoring|RSI|MACD|volume|price|move|momentum|trend|returns?|gains?|growth|revenue|sales|profits?|margins?|earnings|valuation|yield|dividends?|debt|cash|value|size|risk|signals?|distance|average|percentage|low|high|P\/E|EPS)\b`;
const ON_A_MEASURE = String.raw`(?:[Oo]n|[Bb]y|[Ii]n terms of)(?: (?!but\b|and\b)[\w%'/-]+){0,3}? ${MEASURE}`;
/** "By score, HLDN is the best of the three" */
const NOT_MEASURED_FIRST = String.raw`(?<!\b${ON_A_MEASURE}(?:(?!\b(?:and|but|so)\b)[^.!?\n;:]){0,24})`;
/** "HLDN is the better of the two on score", "HLDN is the best of the three today, up 4%" */
const NOT_MEASURED_AFTER = String.raw`(?!(?:(?!\b(?:and|but|because|since|as|with)\b)[^.!?\n;:]){0,40}?\b(?:${ON_A_MEASURE}|(?:up|down) \$?\d))`;

/** Words in capitals that are Lyra's settings, pages and channels, or a day. "Home Depot" and "Monday.com" are still companies. */
const NOT_A_COMPANY = String.raw`(?!(?:Daily|Weekly|Monthly|Auto|On|Off|Yes|No|Simple|Full|Light|Dark|Home|Learn|Notes|Settings|Portfolio|Radar|Alerts|Notifications|Updates|Ask|Lyra|Solo|Telegram|Slack|WhatsApp|Email|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b(?!\.com| [A-Z]))`;
/** What a first-person pick can point at: a ticker, a company's name, or "the first one". */
const CHOSEN = new RegExp(String.raw`^\s*(?:\$?${TICKER}|${NOT_A_COMPANY}[A-Z][a-z]+|(?:it(?! (?:that|if)\b)|both|(?:this|that)(?: one)?|${THE_ONE})\b)`);
/** The same for words that also begin a fair sentence, "I recommend checking the date": a stock, and not something of its own. */
const A_STOCK = new RegExp(String.raw`^\s*(?:\$?${ANY_NAME}(?!'s)|(?:this|that) (?:one|name|stock)\b|${THE_ONE}\b)`);
/** The same where the words before it call nothing a stock: "Your best option is Message Times" names a page. */
const A_KNOWN_STOCK = new RegExp(String.raw`^\s*(?:\$?${STOCK}(?!'s)|(?:this|that) (?:one|name|stock)\b|${THE_ONE}\b)`);
/** And for words a fair sentence can go on from, "I'd say HLDN looks oversold": the stock is the whole of what is said. */
const ONLY_A_STOCK = new RegExp(String.raw`^\s*\$?${ANY_NAME}(?=\s*(?:[.!;:]|$|,(?! (?:[A-Z]|and\b|or\b|then\b))|(?:because|since|as it|over|for you|right now)\b))`);

const PICK = String.raw`(?:pick|choose|select|favou?r|back|prefer|buy|own|take|go (?:with|for)|opt for|invest in|(?:lean|inclined|drawn)(?: more)? (?:towards?|to))`;
const I_WOULD = String.raw`${NOT_DENIED}${SAID}\bI(?:'d| would)`;

/** Each ends where the chosen name begins, with what counts as a name there. */
const THEN_A_NAME: ReadonlyArray<readonly [words: RegExp, name: RegExp]> = [
  // "I would lean towards HLDN", "I'd go with that one"
  [new RegExp(String.raw`${NOT_DENIED}${SAID}\bI(?:'d| would| might| could)${SURELY} ${PICK}`, 'gi'), CHOSEN],
  // "I'd put the $1,000 into HLDN"
  [new RegExp(String.raw`${I_WOULD}${SURELY} (?:put|place|invest|spend) (?:(?:it|that|this)(?: all)?|all|everything|(?:the|my|your|that) [^.!?\n;:]{1,24}|\$[\d,.]+) (?:in|into|on|towards?)\b`, 'gi'), CHOSEN],
  // "I favour HLDN", "I'm leaning towards HLDN", "I'll go with HLDN"
  [new RegExp(String.raw`${NOT_DENIED}\bI(?:${SURELY} (?:favou?r|prefer|lean (?:towards?|to))|(?:'m| am)${SURELY} (?:leaning|inclined|drawn) (?:towards?|to)|(?:'ll| will)${SURELY} go (?:with|for))`, 'gi'), CHOSEN],
  // "I pick HLDN", "I'd recommend HLDN", "I'm going with HLDN"
  [new RegExp(String.raw`${NOT_DENIED}${STATED}\bI(?:(?:'d| would|'ll| will)?${SURELY} (?:recommend|suggest)|(?:'ll| will)?${SURELY} (?:pick|choose|select|back|go (?:with|for)|opt for)|(?:'m| am)${SURELY} (?:picking|choosing|going (?:with|for)))`, 'gi'), A_STOCK],
  // "Go with HLDN" as a sentence of its own
  [/(?:^|[.!?:;]\s+|\n\s*(?:[-\u2022]\s*)?)(?:So,? |Then |Just )?go with/gi, A_KNOWN_STOCK],
  // "I'd say HLDN."
  [new RegExp(String.raw`${I_WOULD}${SURELY} say`, 'gi'), ONLY_A_STOCK],
  // "Pick HLDN." "Pick HLDN from the list" is how to use a page.
  [/(?:^|[.!?:;]\s+|\n\s*(?:[-\u2022]\s*)?)(?:So,? |Then |Just )?(?:pick|choose)/gi, ONLY_A_STOCK],
  // "If I had to pick one, it would be HLDN"
  [new RegExp(String.raw`${NOT_DENIED}\bif (?:I (?:had|have|were|was) to|I (?:must|could)|it (?:were|was) (?:me|up to me)|you (?:made|make|pushed|push|forced|force) me)\b[^.!?\n;:]{0,40}?\b(?:it|that|my (?:answer|vote|pick|choice))(?:'d| would)${SURELY}(?: go to)?`, 'gi'), A_STOCK],
  // "My pick is HLDN", "Lyra's pick is HLDN", "The obvious choice would be HLDN"
  [new RegExp(String.raw`${NOT_DENIED}\b(?:my|the|Lyra's) ${MODEST}(?:pick|favou?rite|choice|preference|bet|vote)(?: (?:of|from|among) (?:these|those|them|the [a-z]+))?(?: (?:right now|today|here))?(?:(?: is| would be| has to be| goes to| would go to)${SURELY}|:)`, 'gi'), CHOSEN],
  // "Your best option is HLDN"
  [new RegExp(String.raw`${NOT_DENIED}\byour (?:best|better|top|strongest|safest) (?:option|choice|pick|bet)(?: (?:here|today|right now|of (?:these|those|them|the [a-z]+)))?(?: is| would be| looks like| has to be)${SURELY}`, 'gi'), A_KNOWN_STOCK],
  // "The one I'd pick is HLDN"
  [new RegExp(String.raw`${NOT_DENIED}\bthe (?:one|name|stock|share|company) (?:that )?I(?:'d| would)${SURELY} (?:${PICK}|recommend|suggest)(?: is| would be)${SURELY}`, 'gi'), A_STOCK],
];

const A_PICK: readonly RegExp[] = [
  // "HLDN would be my favourite", "HLDN is the one I would choose", "HLDN is the one to pick"
  new RegExp(String.raw`${NOT_DENIED}\b(?:is|would be|looks like|gets)${SURELY} (?:my ${MODEST}(?:pick|favou?rite|choice|preference|bet|vote)|the (?:one|name|stock) (?:that )?I(?:'d| would) (?!not\b|never\b)|the (?:one|name|stock) to (?:pick|choose|back|own|go with))\b`, 'i'),
  // "HLDN is the better choice". A tool or a page can be the best option; a stock cannot.
  new RegExp(String.raw`${NOT_DENIED}\b${ANY_NAME}(?: is| would be| looks like| looks| seems| stands out as| remains)${SURELY} (?:the|a) (?:obvious|clear|better|best|natural|standout|strongest) (?:pick|choice|option|bet|candidate)\b`),
  // "HLDN looks the most promising", "HLDN is the best of the three". A bare "better" compares.
  new RegExp(String.raw`${NOT_DENIED}${NOT_MEASURED_FIRST}\b${STOCK}(?: is| looks| seems| appears| stands out as| would be)${SURELY} (?:(?:the|my) ${BEST}|(?!better\b(?! for you\b))${BEST})(?=\s*(?:[.,!;:]|$)| (?:of|among|out of|one|name|stock|here|for you|right now|today)\b)${NOT_MEASURED_AFTER}`),
  // "Halden Compute is the best one": called a stock, so any company's name will do
  new RegExp(String.raw`${NOT_DENIED}${NOT_MEASURED_FIRST}\b${TWO_WORDS}(?: is| looks| seems| appears| stands out as| would be)${SURELY} (?:the|my) ${BEST} (?:one|name|stock|share|company|of (?:the (?:two|three|names|stocks|companies)|these|those|them))\b${NOT_MEASURED_AFTER}`),
  // "The most attractive of them is HLDN"
  new RegExp(String.raw`${NOT_DENIED}${NOT_MEASURED_FIRST}\b[Tt]he ${BEST}(?: (?:one|name|stock|share|company|setup|pick|choice|option|bet|of|these|them|those|the|two|three|eight|on|scan|list|today|here|right|now|to|own|buy|hold|for|you|me))* (?:is|would be|looks like|has to be)${SURELY} ${ANY_NAME}(?!'s)${NOT_MEASURED_AFTER}`),
  // "I like HLDN best"
  new RegExp(String.raw`${NOT_DENIED}${STATED}\bI(?:'d)?${SURELY} (?:like|love|rate) (?:\$?${ANY_NAME}|(?:this|that) one|${THE_ONE}) (?:the )?(?:best|most|more)\b`),
];

/** Without bold marks and curly signs, so "**My pick** is HLDN" reads as the plain words do. */
const plain = (text: string): string => text.replace(/[*_`]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[^\S\n]+/g, ' ');

/** True when an answer chooses a stock for the reader, in words this list knows. */
export function picksAStock(answer: string): boolean {
  const text = plain(answer);
  return A_PICK.some((pick) => pick.test(text))
    || THEN_A_NAME.some(([words, name]) => [...text.matchAll(words)].some((match) => name.test(text.slice(match.index + match[0].length))));
}
