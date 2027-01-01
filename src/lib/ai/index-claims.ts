/**
 * An answer never says what an index or the whole market did, or did not do, when it was given no index figure.
 *
 * Solo's market read is worked out from the closing prices of the names Lyra lists, and says so: "it covers those
 * names, not an index or the whole market". A model read that note as a finding and opened "not a story driven at
 * the index level", on a day the S&P 500 fell 0.9% (live walk of 1 January 2027). Nothing it was given could show
 * that either way, so code puts the plain truth in the sentence's place.
 *
 * Only a claim about how an index or the whole market moved on the day is changed, and the rest of its sentence is
 * kept. A sentence that says what an index is, names a fund that follows one, repeats what the read covers, names
 * the Nasdaq as an exchange, speaks in general or of a past year, or says a company joined an index is left as it
 * was written: the first rule here replaced each of those (two readers' findings, 1 January 2027). When the model was given an
 * index's own move (the main site's hourly snapshot), nothing is changed at all.
 */

/** What stands in the sentence's place. No figure, and nothing about which way anything moved. */
export const NO_INDEX_READ = "Lyra's read covers the names it lists, so it cannot say what an index or the whole market did.";

/** True when the model was given an index's own move: the hourly snapshot's S&P 500 or Nasdaq figure. */
export function indexMoveGiven(system: string): boolean {
  return /^MACRO \(live hourly snapshot\):.*\b(?:S&P ?500|Nasdaq) [-+]?\d/m.test(system);
}

const NAME = String.raw`(?:index(?:es)?|indices|S&P(?: ?500)?|Nasdaq(?: ?100| Composite)?|Dow Jones|Russell ?2000|ASX ?200|All Ordinaries|(?:broad(?:er)?|wider|whole|overall|entire) market|market[- ]wide|market as a whole)`;
/** How something moved. "Is", "means" and "covers" are not here: a definition or the read's own cover is not a claim about the day. */
const MOVE = String.raw`(?:rose|rise[sn]?|rising|fell|falls?|fallen|falling|gain(?:ed|s)?|lost|loss(?:es)?|drop(?:ped|s)?|climb(?:ed|s)?|slid|slipp?ed|clos(?:ed|es)|end(?:ed|s)|finish(?:ed|es)|mov(?:ed|es?)|dr(?:ove|iven|ives?)|led|flat|up|down|higher|lower|sell[- ]?off|sold off|rall(?:y|ied|ies)|pull(?:ed)? back|weak(?:er|ness)?|strong(?:er)?|strength|steady|unchanged|mixed)`;
/**
 * A claim is the index and its move standing together, never the two words anywhere in one sentence: that rule
 * replaced "Nvidia closed at US$134.85 on the Nasdaq" (a reader's finding, 1 January 2027). Four shapes:
 * the index then its move within a few words ("the S&P 500 also closed lower"); the move then where ("weakness
 * across the whole market"); something moving the index ("nothing moved the indices"); and "at the index level".
 */
const CLAIM = new RegExp([
  String.raw`\b${NAME}\b(?:[\s,]+[\w%'\u2019.-]+){0,3}?[\s,]+${MOVE}\b`,
  String.raw`\b${MOVE}\b(?:\s+[\w-]+){0,3}?\s+(?:at|by|across|in|for|of|from)\s+(?:the\s+)?(?:major\s+|main\s+)?${NAME}\b`,
  String.raw`\b(?:moved|drove|lifted|hit|dragged|pushed|pulled|sank|shook|rattled)\s+(?:the\s+)?(?:major\s+|main\s+)?${NAME}\b`,
  String.raw`\b(?:at|on) (?:the|an) index level\b|\bindex[- ]level\s+(?:move|story|day|session|selling|buying|weakness|strength|rally|sell[- ]?off)`,
].join('|'), 'i');

/** Uses of an index's name that say nothing of how it moved. They are taken out before the check. */
const NOT_A_MOVE: readonly RegExp[] = [
  // An indicator with "index" in its name is one stock's figure, or another reading: the RSI above all. A currency's
  // trade-weighted index is a figure Lyra may hold, and is not a share index.
  /\b(?:relative strength|fear ?(?:&|and) ?greed|volatility|consumer price|price|trade[- ]weighted|dollar|currency) ind(?:ex(?:es)?|ices)\b/gi,
  // The index as what ONE company is in: "a Nasdaq stock", "a Nasdaq 100 company", "an S&P 500 member". The move
  // that follows is the company's own (a reader's finding, 1 January 2027). The singular only: "Nasdaq stocks fell"
  // and "S&P 500 companies mostly fell" say what a market did, and are claims.
  /\b(?:S&P(?: ?500)?|Nasdaq(?: ?100| Composite)?|Dow Jones|Russell ?2000|ASX ?200|All Ordinaries|index)[- ](?:stock|share|company|name|member|constituent|listing)\b/gi,
  // What the read covers, which a model is asked to say: "not an index or the whole market".
  /\b(?:not|never|nor|neither|rather than|instead of)\s+(?:an?\s+|the\s+)?(?:index|whole market|broad(?:er)? market)(?:\s+(?:or|nor|and)\s+(?:an?\s+|the\s+)?(?:index|whole market|broad(?:er)? market))*/gi,
  // The Nasdaq as the exchange a share trades on.
  /\b(?:on|listed on|trades on) (?:the )?Nasdaq\b(?! ?(?:100|Composite))|\bNasdaq\s*:\s*[A-Z.]*|\bNasdaq[- ](?:listed|traded)\b/gi,
  // Joining or leaving an index.
  /\b(?:added to|join(?:ed|s|ing)?|included in|inclusion in|entry (?:in)?to|removed from|dropped from|(?:a |its )?(?:member|part|constituent) of)\s+(?:the\s+)?(?:S&P(?: ?500)?|Nasdaq(?: ?100| Composite)?|Dow Jones|Russell ?2000|ASX ?200|All Ordinaries|index)\b/gi,
];
/** A fund or a product that follows an index is a thing, not the day's market. */
const A_FUND = /\b(?:funds?|ETFs?|tracks?|tracking|follows?)\b/i;
/** A general statement, said before the move, is not about the day: "when the whole market falls". */
const IN_GENERAL = /\b(?:when(?:ever)?|if|can|could|may|might|tends? to|usually|often|typically|generally|in general|historically|over time)\b/i;
/** Neither is a move in a named year: "in 2008 the S&P 500 fell 38%". */
const A_YEAR = /\b(?:in|since|during|before|after|until|from|by|of) (?:19|20)\d{2}\b/i;

function aboutTheIndex(sentence: string): boolean {
  const words = NOT_A_MOVE.reduce((left, use) => left.replace(use, ' '), sentence);
  const claim = CLAIM.exec(words);
  if (!claim || A_FUND.test(words) || A_YEAR.test(words)) return false;
  return !IN_GENERAL.test(words.slice(0, claim.index + claim[0].length));
}

/** Where one sentence turns from one claim to another: a colon, a semicolon, or "while", "but" and their like. */
const TURN = /[:;]\s+|,?\s+(?=(?:while|whereas|but|although|though|even as)\s)/;

export function guardIndexClaims(text: string, system: string): { text: string; corrected: boolean } {
  if (indexMoveGiven(system)) return { text, corrected: false };
  let corrected = false;
  // A full stop inside a figure does not end a sentence. Every character lands in a piece, so a list row is kept.
  const pieces = text.match(/(?:[^.!?\n]|\.(?=\d))+[.!?]*|\n+|[.!?]+/g) ?? [text];
  const out = pieces.map((sentence) => {
    if (!aboutTheIndex(sentence)) return sentence;
    const lead = /^\s*(?:[-*\u2022]\s+)?/.exec(sentence)?.[0] ?? '';
    // The rest of the sentence is another claim when it is not about the index: "HLDN rose 6.2% while the S&P 500
    // fell" keeps HLDN's move. When no part holds the claim by itself, the whole sentence goes.
    const parts = sentence.slice(lead.length).split(TURN).filter((part) => part.trim());
    const others = parts.filter((part) => !aboutTheIndex(part));
    const kept = (others.length < parts.length ? others : [])
      .map((part) => part.trim().replace(/^(?:while|whereas|but|although|though|even as)\s+/i, '').replace(/[,.!?\s]+$/, ''))
      .filter(Boolean)
      .map((part) => `${part[0]!.toUpperCase()}${part.slice(1)}.`);
    const said = corrected ? [] : [NO_INDEX_READ];
    corrected = true;
    return lead + [...said, ...kept].join(' ');
  });
  // A sentence that was only a second claim about the index leaves nothing: close the gap it leaves.
  return { text: corrected ? out.join('').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : text, corrected };
}
