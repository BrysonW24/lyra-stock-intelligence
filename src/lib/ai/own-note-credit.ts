/**
 * Lyra's own theme note is never given to someone else.
 *
 * What could weaken a theme is a note Lyra's authors wrote. It reaches a model beside a company's release and the
 * headlines about it, and a model gave it to the source of the line next to it: "Investor relations noted on 17 Nov
 * 2026 that ... a sustained cut in hyperscaler capex guidance would weaken that buildout thesis" (live walk of
 * 1 January 2027). The company said no such thing, and 17 November was the day of another record.
 *
 * A sentence that uses the note's words and credits anyone but Lyra is replaced with the note under its own name and
 * month. A sentence that uses them with no credit, or with Lyra's, is left as it was written. Only the words beside
 * the note's own are read for a credit, so a note that itself speaks of "management" or "guidance" is not one.
 */
import { RESEARCH_AS_OF } from '@/lib/research-as-of';

/** Every "What could weaken the theme" note the model was given, as written. */
export function ownNotesGiven(system: string): string[] {
  return [...system.matchAll(/^What could weaken the theme(?: \([^)\n]*\))?: (.+)$/gm)].map((line) => line[1]!.trim());
}

const wordsOf = (text: string): string[] => text.toLowerCase().replace(/[\u2018\u2019]/g, "'").match(/[a-z0-9$%']+/g) ?? [];
/**
 * The fewest words in a row, shared with the note, that make a sentence a use of it. Four was too few: "The company
 * reported a sustained cut in costs over the year" shares four with a note and is the company's own true statement,
 * and it was replaced by the note (a reader's finding, 1 January 2027).
 */
const RUN = 6;

/** The words of a sentence that stand before and after its use of the note, or null when it does not use it. */
function beside(sentence: string, note: string): string | null {
  const said = wordsOf(sentence);
  const runs = new Set<string>();
  const written = wordsOf(note);
  for (let at = 0; at + RUN <= written.length; at += 1) runs.add(written.slice(at, at + RUN).join(' '));
  const shared = said.map((_, at) => at + RUN <= said.length && runs.has(said.slice(at, at + RUN).join(' ')));
  const first = shared.indexOf(true);
  if (first < 0) return null;
  return [...said.slice(0, first), '|', ...said.slice(shared.lastIndexOf(true) + RUN)].join(' ');
}

/** Someone said it: a word of saying, or a party named as its source. */
const ANOTHERS = /\b(?:noted|notes|said|says|stated|states|warned|warns|reported|reports|flagged|flags|cautioned|cautions|told|disclosed|discloses|acknowledged|acknowledges|according to|investor relations|press release|the release|the filing|the company|management|executives?|analysts?|its (?:filing|release|accounts|annual report|quarterly report|results))\b/;
const LYRAS = /\blyra(?:'s)?\b|\btheme notes?\b/;

export function guardOwnNoteCredit(text: string, system: string): { text: string; corrected: boolean } {
  const notes = ownNotesGiven(system);
  if (notes.length === 0) return { text, corrected: false };
  const month = /^Theme notes, ([A-Z][a-z]+ \d{4})\b/m.exec(system)?.[1] ?? RESEARCH_AS_OF;
  let corrected = false;
  // A full stop inside a figure does not end a sentence. Every character lands in a piece, so a list row is kept.
  const pieces = text.match(/(?:[^.!?\n]|\.(?=\d))+[.!?]*|\n+|[.!?]+/g) ?? [text];
  const wrong = pieces.map((sentence) => notes.find((note) => {
    const around = beside(sentence, note);
    return around !== null && ANOTHERS.test(around) && !LYRAS.test(around);
  }));
  // What the answer says outside the wrong sentences. A note can run to more than one sentence, so it is read whole.
  const rest = pieces.filter((_, at) => !wrong[at]).join('');
  const out = pieces.map((sentence, at) => {
    const note = wrong[at];
    if (!note) return sentence;
    corrected = true;
    // Said once: when the note already stands elsewhere under Lyra's name, the wrong sentence is only taken out.
    const elsewhere = rest.includes(note) || wrong.indexOf(note) !== at;
    const lead = /^\s*(?:[-*\u2022]\s+)?/.exec(sentence)?.[0] ?? '';
    return elsewhere ? '' : `${lead}Lyra's theme notes of ${month} say what could weaken it: ${note}`;
  });
  return { text: corrected ? out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : text, corrected };
}
