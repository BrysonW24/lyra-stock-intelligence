/**
 * An answer never says what an index or the whole market did, or did not do, when it was given no index figure.
 *
 * Solo's market read is worked out from the closing prices of the names Lyra lists, and says so: "it covers those
 * names, not an index or the whole market". A model read that note as a finding and opened "not a story driven at
 * the index level", on a day the S&P 500 fell 0.9% (live walk of 1 January 2027). Nothing it was given could show
 * that either way, so code puts the plain truth in the sentence's place.
 *
 * Only a sentence about how an index or the whole market moved is changed. One that says what an index is, names
 * a fund that follows one, or repeats what the read covers is left as it was written. When the model was given an
 * index's own move (the main site's hourly snapshot), nothing is changed at all.
 */

/** What stands in the sentence's place. No figure, and nothing about which way anything moved. */
export const NO_INDEX_READ = "Lyra's read covers the names it lists, so it cannot say what an index or the whole market did.";

/** True when the model was given an index's own move: the hourly snapshot's S&P 500 or Nasdaq figure. */
export function indexMoveGiven(system: string): boolean {
  return /^MACRO \(live hourly snapshot\):.*\b(?:S&P ?500|Nasdaq) [-+]?\d/m.test(system);
}

const INDEX = /\b(?:index[- ]level|index(?:es)?|indices|S&P(?: ?500)?|Nasdaq(?: ?100| Composite)?|Dow Jones|Russell ?2000|ASX ?200|All Ordinaries|(?:the )?(?:broad(?:er)?|wider|whole|overall|entire) market|market[- ]wide|the market as a whole)\b/i;
/** How something moved, or what drove it. "Is", "means" and "covers" are not here: a definition or the read's own cover is not a claim about the day. */
const MOVED = /\b(?:rose|rise[sn]?|rising|fell|falls?|fallen|falling|gain(?:ed|s)?|lost|loss(?:es)?|drop(?:ped|s)?|climb(?:ed|s)?|slid|slipp?ed|clos(?:ed|es)|end(?:ed|s)|finish(?:ed|es)|mov(?:ed|es?)|dr(?:ove|iven|ives?)|led|flat|up|down|higher|lower|sell[- ]?off|sold off|rall(?:y|ied|ies)|pull(?:ed)? back|weak(?:er|ness)?|strong(?:er)?|strength|steady|unchanged|mixed|level|story|did|saw|had)\b/i;
/** An indicator with "index" in its name is one stock's figure, or another reading, not the market's move: the RSI above all. */
const NOT_THE_MARKETS = /\b(?:relative strength|fear ?(?:&|and) ?greed|volatility|consumer price|price) ind(?:ex(?:es)?|ices)\b/gi;
/** A fund or a product that follows an index is a thing, not the day's market. */
const A_FUND = /\b(?:funds?|ETFs?|tracks?|tracking|follows?)\b/i;

function aboutTheIndex(sentence: string): boolean {
  const words = sentence.replace(NOT_THE_MARKETS, ' ');
  return INDEX.test(words) && MOVED.test(words) && !A_FUND.test(words);
}

export function guardIndexClaims(text: string, system: string): { text: string; corrected: boolean } {
  if (indexMoveGiven(system)) return { text, corrected: false };
  let corrected = false;
  // A full stop inside a figure does not end a sentence. Every character lands in a piece, so a list row is kept.
  const pieces = text.match(/(?:[^.!?\n]|\.(?=\d))+[.!?]*|\n+|[.!?]+/g) ?? [text];
  const out = pieces.map((sentence) => {
    if (!aboutTheIndex(sentence)) return sentence;
    const lead = /^\s*(?:[-*\u2022]\s+)?/.exec(sentence)?.[0] ?? '';
    // What follows a colon or a semicolon is another claim when it is not about the index: its figures are kept.
    const [, ...rest] = sentence.slice(lead.length).split(/[:;]\s+/);
    const kept = rest.filter((part) => part.trim() && !aboutTheIndex(part)).join('; ').trim();
    const said = corrected ? '' : NO_INDEX_READ;
    corrected = true;
    const after = kept ? kept[0]!.toUpperCase() + kept.slice(1) + (/[.!?]$/.test(kept) ? '' : '.') : '';
    return lead + [said, after].filter(Boolean).join(' ');
  });
  // A sentence that was only a second claim about the index leaves nothing: close the gap it leaves.
  return { text: corrected ? out.join('').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : text, corrected };
}
