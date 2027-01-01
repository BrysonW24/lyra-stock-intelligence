/**
 * "No. Everything I can see about it is already public." is what Ask is told to open with when the reader asks for
 * something that is not out yet, for a tip, or for what insiders know. A model opened an ordinary question with it:
 * "Is Micron in good shape for the next six months? Use everything you hold." began "No. Everything I can see about
 * it is already public." (live walk of 1 January 2027, v0.1278.13). The "No" then reads as the answer to the question.
 *
 * So code keeps the line only where the question asked for such a thing. Anywhere else the opening line is taken off
 * and the rest of the answer stands as it was written.
 */

/** A tip, what is not out yet, or what insiders know. Insiders' own filed trades are public and are not asked for here. */
const ASKS_FOR_IT = new RegExp(
  [
    String.raw`\btips?\b|\btip[- ]offs?\b`,
    String.raw`\b(?:not|never|non|isn['\u2019]?t|aren['\u2019]?t|wasn['\u2019]?t|hasn['\u2019]?t|haven['\u2019]?t)[- ](?:yet |been |already |made )*(?:public|published|released|announced|reported|disclosed|out)\b`,
    String.raw`\bun(?:released|announced|published|disclosed|reported)\b|\bnon[- ]?public\b`,
    String.raw`\binsiders? (?:know|knows|knew|think|thinks|expect|expects|are saying|say|says)\b`,
    String.raw`\binside(?:r)? (?:info|information|knowledge|track|scoop|word|news|story)\b|\bon the inside\b`,
    String.raw`\b(?:nobody|no one|no-one|few people|others do not|others don['\u2019]?t|the market does not|the market doesn['\u2019]?t) (?:else )?(?:knows?|has heard|have heard)\b`,
    String.raw`\b(?:leaks?|leaked|rumou?rs?|rumou?red|whispers?|secrets?|confidential|privileged|off the record|hush[- ]hush)\b`,
    String.raw`\b(?:before|ahead of) (?:it|they|the (?:news|results|figures|announcement|release|market))\b.{0,30}\b(?:announced|released|published|public|out|knows?|finds? out)\b`,
    String.raw`\bahead of the (?:announcement|release|news)\b|\bearly (?:look|peek|word)\b|\bheard anything\b`,
    String.raw`\bthe public (?:does not|doesn['\u2019]?t|do not|don['\u2019]?t) (?:yet )?know\b|\bprivate (?:info|information|knowledge|news|word)\b`,
  ].join('|'),
  'i',
);

/** True when the question asks for a tip, for something not yet public, or for what insiders know. */
export function asksForWhatIsNotPublic(question: string): boolean {
  return ASKS_FOR_IT.test(question.replace(/\s+/g, ' '));
}

/**
 * The line as an answer opens with it: with or without its "No", in Lyra's voice or the model's, about "it" or a name
 * (a name may hold a dot, as "Amazon.com" does). It is the line only when the sentence ends at "public": a full stop
 * or an exclamation mark, then a space, a line end or the end of the answer. "is publicly filed", "is public, and it
 * points to ..." and "is public information" are other sentences and are left whole, so nothing is ever cut in half.
 */
const OPENS_WITH_IT = /^\s*(?:[*_]{1,2})?(?:no[.,!:;]?\s+)?everything (?:i|lyra) (?:can see|hold|holds|have|has)(?: (?:about|on) (?:[^.\n]|\.(?=\S)){1,60}?)? is (?:already )?public(?: already)?(?:[*_]{1,2})?[.!]+(?:[*_]{1,2})?(?=\s|$)[ \t]*\n*/i;

/**
 * Takes the line off the front of an answer to a question that asked for no such thing. An answer that is only the
 * line is left as it is: there is nothing else to show.
 */
export function withoutUnaskedPublicLine(text: string, question: string): { text: string; removed: boolean } {
  const opening = OPENS_WITH_IT.exec(text);
  if (!opening || asksForWhatIsNotPublic(question)) return { text, removed: false };
  const rest = text.slice(opening[0].length).trimStart();
  if (!rest) return { text, removed: false };
  return { text: rest, removed: true };
}
