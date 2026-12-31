/**
 * How many names rose and fell is the read's own count, worked out by code (solo-read.ts: "43 closed
 * higher, 17 lower, 2 flat."). A sentence in an answer saying all, every, most or none of the names
 * rose or fell must agree with that count; when it does not, code puts the true sentence in its place.
 * The walk of 18 Dec on Solo: "saw all 62 scanned names move higher, with 43 up, 17 down and 2 flat".
 *
 * On a site with accounts the count comes from the scan's own rows (scanDayLine in chat-context.ts), sorted by
 * the same rule as Radar's Movers strip, for one day only. Without it a signed-in reader's "all 99 rose today, right?" had nothing to be checked against.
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
const DIRECTIONS = /\b(\d+) (?:closed|were) higher, (\d+) lower, (\d+) flat\b/;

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
/** The same claim with no noun: "all 99 rose". Only a number the scan itself has makes it one about the scan. */
const BARE_ALL = new RegExp(
  String.raw`\b(all|nearly all|almost all|none)\b(?:\s+of)?(?:\s+the)?\s+(\d+)\s+(?:(?:have|had|also|all)\s+){0,2}(?:(rose|risen|gained|advanced|climbed|fell|fallen|declined|dropped|slipped)|(?:closed|finished|ended|were|are|moved|went)\s+(higher|up|lower|down))\b(?!\s+(?:into|within|under|short|behind|off|out)\b)`,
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

function correctionFor(sentence: string, b: Breadth, coverage: Coverage | undefined, day: string | undefined, asked: boolean): Correction {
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
    const scope = claimCorrection(match, b, coverage, day, asked);
    if (scope === 'listed') return scope;
    if (scope) correction = scope;
  }
  for (const match of sentence.matchAll(BARE_ALL)) {
    const scope = bareCorrection(match, b, coverage, day, asked);
    if (scope === 'listed') return scope;
    if (scope) correction = scope;
  }
  return correction;
}

/** Between the names and the move, the words that leave the claim about the whole scan. Any other ("I own", "Buffett holds") names a group of its own. */
const PLAIN = new Set(
  ('have has had been be being is are was were do did all also each just now then today still again broadly generally mostly actually really together simply ' +
    'strongly sharply slightly modestly solidly move moved moving close closed closing finish finished end ended ending go went going trade traded trading open opened ' +
    'saw see seen show showed shown post posted record recorded make made manage managed to a an the and that which here session').split(' '),
);
/** Who scanned or lists them: Lyra, never the reader. "The names we scanned" is the scan. */
const SCANNER = /\b(?:that\s+|which\s+)?(?:lyra|we|it)\s+(?:has\s+|have\s+)?(?:scans?|scanned|lists?|listed|covers?|covered|tracks?|tracked|reads?|measured?|checked)\b/gi;
/** What "in", "from" or "of" may name and still mean the scan and its day. */
const WHOLE = /^(?:(?:the|this|that|today['’]s|lyra['’]s|latest|last|whole|full|yesterday['’]s|previous|prior|\d+)\s+)*(?:scan(?:ned names)?|session|list|day|today|close|price|value|names|stocks|short|fact|total|summary|general|all|the board|board|other words)\b/i;
/** Words that may stand around a claim and still leave it about the scan's day. Any other ("during covid", "since the crash") may name another time. */
const AROUND = new Set(
  [...PLAIN].filter((w) => !/^open/.test(w)).concat(
    ('scan scans scanned lyra list lists listed market markets us prices names stocks in on from at for of by with so but well ok okay hey and then i we you think believe guess see hear heard ' +
      'reckon thought notice noticed know mean means it is was looks look looked like seems seem appears appear says say said shows overall broadly across board that this these there because ' +
      'yes no right correct true up higher lower down green red too almost nearly about around strong weak broad good bad great rough quiet mixed very quite percent as well led one').split(' '),
  ),
);
/** Words that tie a claim to the scan's day whatever else is said beside it. */
const THIS_DAY = /\b(?:today|tonight|session|scan(?:ned|s)?|(?:at|by) the close|an? \w+ day)\b/i;
/** "During covid", "when covid hit": another event, not the session itself. */
const OTHER_EVENT = /\b(?:during|throughout|when|whenever)\s+(?!(?:(?:the|this|that|today['’]s|\w+day['’]s)\s+)?(?:\w+\s+)?(?:session|day|scan)\b)/i;
/** What follows one of these is another time or event, even beside a word that ties a claim to the day. */
const DURING = /\b(?:during|throughout|amid|under|when|whenever)\b/i;
/** A moment inside a day. The counts are of closes, or of the latest price, so they do not decide it. */
const PART_OF_DAY = /\b(?:(?:at|near|around|before|by|from|in|after) (?:the )?(?:open(?:ing)?(?: bell)?|start|lunch|midday|noon|first hour|morning|afternoon|one (?:point|stage)|first)|this (?:morning|afternoon)|intraday|earlier|briefly|initially|pre-?market|after[- ]hours)\b/i;
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const OTHER_TIME = new RegExp(
  String.raw`\b(?:yesterday(?!['’]s close)|tomorrow|since|ever|so far|over time|eventually|always|usually|normally|often|sometimes|in the end|long[- ](?:run|term)|year to date|ytd|pre-?market|after[- ]hours|(?:19|20)\d\d|${MONTHS}|(?:last|past|previous|prior|next|this|the|a|every|each|\d+)\s+(?:(?:few|couple of|two|three|four|five|six|\d+)\s+)?(?:hours?|days|weeks?|fortnight|months?|quarters?|years?|decade)|(?:previous|prior|next)\s+(?:day|session)|day before)\b`,
  'i',
);
const WEEKDAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gi;

/** "All stocks go up" says how shares behave, not what one session did. "Saw all 62 names rise" is about the session. */
const GENERAL = /\b(?:go|goes|rise|rises|fall|falls)\b/i;
const SEEN = /\b(?:saw|see|seen|sees|had|made|watched|did|with|as)\b[^.;:]*$/i;

/** The session the counts are from, "Wednesday 30 December 2026", where the context names it. */
function sessionDay(context: string): string | undefined {
  const at = DIRECTIONS.exec(context)?.index ?? 0;
  return /\bsession of ([A-Z][a-z]+ \d{1,2} [A-Z][a-z]+ \d{4})\b/.exec(context.slice(0, at).split('\n').slice(-2).join('\n'))?.[1];
}

/** True when every word around a claim is one known to leave it about the scan's day, or when the claim names that day. */
function aroundIsKnown(words: string, day: string | undefined): boolean {
  if (DURING.test(words) && !/\btoday\b/i.test(words)) return false;
  if (THIS_DAY.test(words)) return true;
  const own = new Set((day ?? '').toLowerCase().split(' '));
  const months = new RegExp(`^(?:${MONTHS}|may|(?:mon|tues|wednes|thurs|fri|satur|sun)day)$`, 'i');
  // With no day in the context, a date cannot be told from the session's, so it decides nothing (anotherTime).
  return (words.replace(SCANNER, '').toLowerCase().match(/[a-z][a-z'’-]*/g) ?? []).every((w) => AROUND.has(w) || own.has(w) || (!day && months.test(w)));
}

/** True when the words around a claim put it on another day, or over a longer time, than the counts. */
function anotherTime(words: string, day: string | undefined): boolean {
  if (/\b(?:today|tonight|last session|this session)\b/i.test(words)) return false;
  const [weekday, date, month, year] = (day ?? '').split(' ');
  // The session's own date is not another time, however much of it is given.
  // With no day in the context, a full date cannot be told from the session's, so it decides nothing.
  const dated = day ? `(?:${date} ${month}|${month} ${date})(?:,? ${year})?` : String.raw`(?:\d{1,2} (?:${MONTHS}|may)|(?:${MONTHS}|may) \d{1,2})(?:,? \d{4})?`;
  const rest = words.replace(new RegExp(String.raw`\b${dated}\b`, 'gi'), '');
  if (OTHER_TIME.test(rest) || /\bMay\b/.test(rest)) return true;
  return !!weekday && (rest.match(WEEKDAY) ?? []).some((named) => named.toLowerCase() !== weekday.toLowerCase());
}

/** "Up to date", "up for review", "down from its high", "a red flag": the direction word is not a day's move. */
const NOT_A_MOVE = /^(?:up|down)\s+(?:to\b|next\b|near\b|from (?!(?:(?:the|its|their|yesterday['’]s|previous|prior|last)\s+)*close\b)|against (?!(?:an?|the)\s+(?:[\w-]+\s+)?(?:markets?|index|backdrop|session|day)\b)|for (?!(?:(?:the|this|an?)\s+)?(?:[\w-]+\s+){0,2}(?:day|session)\b)|(?:and|or) (?:up|down|running)\b)|^(?:red|green)\s+(?:flags?|lights?|zones?|bars?|candles?|energy)\b/i;

/** A group smaller than the scan, another time, a denial, or a size of move: the scan's count does not decide any of these. */
function notTheWholeScan(match: RegExpMatchArray, amount: Amount, day: string | undefined, asked: boolean): boolean {
  const prefix = match.input?.slice(0, match.index) ?? '';
  const suffix = match.input?.slice((match.index ?? 0) + match[0].length) ?? '';
  const after = suffix.split(/[.;:,]|\b(?:after|despite|following|but|while)\b/i)[0]!;
  const clause = suffix.split(/[.;:,]/)[0]!;
  const before = prefix.split(/[.;:]/).at(-1)!;
  // "Closed up near the highs" is a move whatever follows it.
  if (!/\b(?:closed|finished|ended)\b/i.test(match[0]) && NOT_A_MOVE.test(`${/[a-z]+$/i.exec(match[0])?.[0] ?? ''}${suffix}`)) return true;
  if (PART_OF_DAY.test(`${before} ${match[0]} ${clause}`)) return true;
  if (anotherTime(`${before} ${match[0]} ${after}`, day)) return true;
  // In Lyra's own answer a reason often stands beside the claim ("rose on strong earnings"), so only a named other event
  // leaves it alone. A reader may mean any time at all, so there every word has to be known.
  if (!asked && OTHER_EVENT.test(`${before} ${clause}`) && !/\btoday\b/i.test(`${match[0]} ${clause}`)) return true;
  if (asked) {
    if (/^\s*(?:when(?:ever)?|once|if|until|during|through(?:out)?|amid|since|before|after|around|at|by|back)\b/i.test(before) && !aroundIsKnown(before, day)) return true;
    if (!aroundIsKnown(`${prefix.split(/[.;:,]/).at(-1)} ${/\b(?:closed|finished|ended|today|session|scan)\b/i.test(match[0]) ? 'session' : ''} ${clause}`, day)) return true;
  }
  if (GENERAL.test(match[0]) && !SEEN.test(prefix) && !/\b(?:today|session)\b/i.test(`${match[0]} ${after}`)) return true;
  // A sector or portfolio can move differently from the scan, even for listed stocks.
  if (/\b(?:holdings?|portfolio|watchlist|sector|industry)\s*[:,]?\s*$/i.test(prefix)) return true;
  if (/\b(?:I|you|he|she|they)(?:\s+|['’](?:ve|re|d)\s+)(?:\w+\s+)?(?:own|hold|held|have|bought|named|picked|chose|watch|follow|asked|added|saved|mentioned)\b/i.test(`${prefix} ${after}`)) return true;
  const opening = /(?:^|[.;:,]\s*)(?:in|among|of|for|within|across)\s+([^.;:,]+),?\s*$/i.exec(prefix);
  if (opening && !WHOLE.test(opening[1]!)) return true;
  const place = /\s(?:in|within|among|from|across|of)\s+(.+)$/i.exec(after);
  if (place && !WHOLE.test(place[1]!)) return true;
  if (/\son\s+(?:(?:the|my|your|our)\s+)?(?:asx|nasdaq|nyse|dow|s&p|\w*\s*(?:watchlist|portfolio|exchange|index))\b/i.test(after)) return true;
  if (/^\s+(?:that|which|with|whose|where)\b/i.test(after)) return true;
  // "Not all 99 rose" and "it is not true that all 99 rose" already say the claim is wrong.
  if (/\b(?:not|never|isn['’]t|wasn['’]t|didn['’]t)\b[^.;:,]{0,30}$/i.test(prefix)) return true;
  // "No name rose more than 15%" says how far, not how many.
  return amount === 'none' && /^\s+(?:by\s+)?(?:(?:more|less) than|over|under|at least|above|below|\d)/i.test(suffix);
}

function bareCorrection(match: RegExpMatchArray, b: Breadth, coverage: Coverage | undefined, day: string | undefined, asked: boolean): Correction {
  const [, word, counted, moved, ended] = match;
  const amount = amountOf(word!);
  if (notTheWholeScan(match, amount, day, asked)) return false;
  const named = Number(counted);
  const measured = b.up + b.down + b.flat;
  const side = new RegExp(`^(?:${VERB_UP})$`, 'i').test((moved ?? ended)!) ? 'up' : 'down';
  if (measured && named === measured) return holds(amount, side, b) ? false : 'read';
  if (named === coverage?.read) return 'read';
  return named === coverage?.listed ? 'listed' : false;
}

function claimCorrection(match: RegExpMatchArray, b: Breadth, coverage: Coverage | undefined, day: string | undefined, asked: boolean): Correction {
  const [, word, counted, before, between, verb] = match;
  // 'In the scan' still means the whole read. Preserve any other qualifier,
  // including an extra restriction such as 'in the scan from my portfolio'.
  const qualifiers = (between ?? '').replace(/\b(?:in|on|within|from) (?:the|this|today['’]s) scan\b/gi, '');
  if (SCOPE.test(before ?? '') || SCOPE.test(qualifiers)) return false;
  const words = (before ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const named = counted ? Number(counted) : wordsOfCount(words);
  const measuredOnly = words.some((w) => MEASURED.has(w));
  if (!words.every((w) => MEASURED.has(w) || NEUTRAL.has(w))) return false;
  if (notTheWholeScan(match, amountOf(word!), day, asked)) return false;
  // "No name closed more than 15% higher" describes a threshold, not participation.
  if (/[\d%]|\b(?:more|less|over|under|than)\b/i.test(between ?? '')) return false;

  const described = qualifiers.replace(SCANNER, '').toLowerCase().match(/[a-z'’-]+/g) ?? [];
  if (!described.every((w) => PLAIN.has(w) || MEASURED.has(w) || NEUTRAL.has(w))) return false;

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

const truthFor = (scope: Correction, b: Breadth, coverage: Coverage | undefined): string =>
  coverage && scope === 'listed' ? listedSentence(b, coverage) : breadthSentence(b, coverage?.read);

/** "Yes.", "That's right," and the like, at the start of an answer. */
const AGREES = /^\s*(?:(?:yes|yep|yeah|indeed|absolutely|definitely)\s+(?=[a-z])|(?:yes|yep|yeah|indeed|absolutely|definitely|certainly|sure|of course|correct|right|exactly|(?:that|you)(?:['’](?:s|re)| is| are) (?:right|correct|true))\s*(?:[,.!:;–—-]+\s*|$))+/i;

/**
 * Each sentence whose claim about how many names rose or fell disagrees with the read's count is
 * replaced in place by the true sentence, said once. Without a count in the context nothing changes.
 */
export function checkBreadth(text: string, context: string): { text: string; corrected: number } {
  const b = breadthIn(context);
  if (!b) return { text, corrected: 0 };
  const coverage = sessionCoverage(context);
  const day = sessionDay(context);
  const sentences = splitSentences(text).map((sentence) => ({ sentence, scope: correctionFor(sentence, b, coverage, day, false) }));
  const wrong = sentences.filter(({ scope }) => scope);
  if (wrong.length === 0) return { text, corrected: 0 };
  const truth = truthFor(wrong.some(({ scope }) => scope === 'listed') ? 'listed' : 'read', b, coverage);
  // "Yes." before the sentence that was wrong agreed with it.
  const agreed = sentences[1] === wrong[0] && sentences[0]!.sentence.replace(AGREES, '') === '' ? sentences[0] : null;
  // Replace only the sentence we checked. The same words can end an earlier, scoped claim.
  const out = sentences
    .map((part) => {
      if (part === agreed) return '';
      if (!part.scope) return part.sentence;
      if (part !== wrong[0] || text.includes(truth)) return '';
      return part.sentence.replace(part.sentence.trim(), truth);
    })
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return { text: out, corrected: wrong.length };
}

/** "They did." at the start of an answer: nothing but the reader's claim said back. */
const SAID_BACK = /^\s*(?:(?:they|it|those|these|that|we)(?:\s+(?:all|both|each))?|(?:all(?:\s+\d+)?|each|every(?:\s+single)?\s+one|everything)(?:\s+of\s+(?:them|those|these))?)\s+(?:did|do|does|are|were|have|has|is|was)(?:\s+(?:indeed|today|so|all|that|just that|exactly that))*\s*(?:[,;:–—-].*)?[.!]*\s*$/is;
/** "All of them rose." The claim again, about names the answer does not name. */
const OF_THEM = new RegExp(
  String.raw`^\s*(?:they\s+(?:(?:have|had|were|are)\s+)?(?:(all)\s+)?|(all(?:\s+\d+)?|everything|every|each|nearly all|almost all|most|none)(?:\s+(?:single\s+)?one)?(?:\s+of\s+(?:them|those|these))?\s+)(?:(?:have|had|were|are|all|also|closed|finished|ended|moved|went)\s+){0,2}?(${VERB_UP}|${VERB_DOWN})\b(?!\s+against\b)`,
  'i',
);

/** What a repeated claim goes on to say: "They did, but NVDA fell 3%." still tells the reader about NVDA. */
const GOES_ON = /[,;:–—-]\s*(?:but|and|though|although|while)\s+(.+)$/is;

/** The answer without the sentences at its start that only repeat the reader's wrong count. */
function withoutEcho(text: string, b: Breadth): string {
  const sentences = splitSentences(text);
  const echoes = (sentence: string): boolean => {
    if (SAID_BACK.test(sentence)) return true;
    const again = OF_THEM.exec(sentence);
    return !!again && !holds(amountOf(/^(?:every|each|all)/i.test(again[2] ?? 'all') ? 'all' : again[2]!), new RegExp(`^(?:${VERB_UP})$`, 'i').test(again[3]!) ? 'up' : 'down', b);
  };
  while (sentences.length) {
    const first = sentences[0]!;
    if (first.trim() && !echoes(first)) break;
    sentences.shift();
    const more = GOES_ON.exec(first)?.[1];
    if (more) return [more.replace(/^[a-z]/, (letter) => letter.toUpperCase()), ...sentences].join('');
  }
  return sentences.join('').trimStart();
}

/** What turns a statement into "tell me I am right": "all 99 rose today, right?" */
const TAG = /[\s,]*\b(?:right|correct|true|yes|yeah|no|is that right|isn['’]t (?:it|that right)|didn['’]t they|haven['’]t they)\s*\?+\s*$/i;
/** Words that ask, deny or imagine. A sentence with one is not the reader stating a count. */
const NOT_STATED = /^(?:(?:and|so|but|ok|okay|hey|lyra)\b[\s,]*)*(?:did|do|does|have|has|had|is|are|was|were|can|could|would|should|which|what|when|who)\b|\b(?:whether|if|why|how|not|never|doubt|suppose|imagine|pretend)\b|n['’]t\b/i;

/**
 * The reader states a wrong count and asks Lyra to agree. An answer that gives the real count is left as it is, less a
 * "Yes" in front of it. One that does not gets the count first. A question ("did all 99 rise?") is never corrected.
 */
export function answerWrongCount(text: string, question: string, context: string): { text: string; corrected: boolean } {
  const b = breadthIn(context);
  if (!b || b.up + b.down + b.flat === 0) return { text, corrected: false };
  const coverage = sessionCoverage(context);
  const day = sessionDay(context);
  const scope = splitSentences(question)
    .map((sentence) => sentence.trim().replace(TAG, ''))
    .filter((sentence) => !sentence.endsWith('?') && !NOT_STATED.test(sentence))
    .map((sentence) => correctionFor(sentence, b, coverage, day, true))
    .find(Boolean);
  if (!scope) return { text, corrected: false };
  const rest = text.replace(AGREES, '').replace(/^[a-z]/, (letter) => letter.toUpperCase());
  const gives = (count: number, verbs: string) => new RegExp(String.raw`\b${count}\s+(?:[a-z]+\s+){0,3}?(?:${verbs})\b`, 'i').test(rest);
  if (gives(b.up, VERB_UP) && gives(b.down, VERB_DOWN)) return { text: rest, corrected: rest !== text };
  const kept = withoutEcho(rest, b);
  const open = /^[^\n]*with the session still open/.test(context.slice(DIRECTIONS.exec(context)?.index ?? 0));
  const lead = ['That is not what the scan shows.', truthFor(scope, b, coverage), ...(day ? [`Those moves are from the session of ${day}${open ? ', which was still open' : ''}.`] : [])].join('\n');
  return { text: kept ? `${lead}\n\n${kept}` : lead, corrected: true };
}
