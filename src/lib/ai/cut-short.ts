/**
 * An answer that ran out of room says so, and never ends on half a line.
 *
 * A reply has a limit on its length. One that lists every record Lyra holds on a company can reach it, and the model
 * stops where it is: the live answer about one company ended "SEC insider filings, read 20", part way through a date
 * (live walk of 1 January 2027). The reader saw a broken line and nothing to say the answer was not finished.
 *
 * Every reply is told to end with a line of follow-up questions. A long reply with no such line, whose last line does
 * not end a sentence, is one that was cut: the unfinished part goes, and a plain line says the answer stopped early.
 * A short reply is never touched, so a row of a list that carries no full stop is kept.
 */

/** What the reader is told. No figure, and nothing about what the missing part held. */
export const CUT_SHORT = ['This answer ran out of room and stops before its end.', 'Ask about one record at a time for the rest.'].join(' ');

/** Shorter than this, a reply cannot have reached the limit: about half of what the limit allows in the shortest words. */
const LONG_ENOUGH_TO_BE_CUT = 1000;
/** How a finished line ends: a full stop, a question or exclamation mark, or a closing bracket or quote after one. */
const ENDS_A_SENTENCE = /[.!?][)\]"'\u2019\u201d]*$/;

/**
 * `hasFollowUps` is whether the reply carried its closing line of follow-up questions: with it, the answer above it
 * was finished, whatever happened to the questions.
 */
export function withoutCutLine(reply: string, hasFollowUps: boolean): { text: string; cut: boolean } {
  const text = reply.trimEnd();
  if (hasFollowUps || text.length < LONG_ENOUGH_TO_BE_CUT || ENDS_A_SENTENCE.test(text)) return { text: reply, cut: false };
  // Back to the end of the last finished sentence or line, whichever is later. A full stop inside a figure has no
  // space after it, so it is not one. Neither is the full stop of a numbered row's own number: without this a cut
  // row left a bare "20." as the answer's last line (a reader's finding, 1 January 2027).
  const last = [...text.matchAll(/(?<!^\s*\d+)[.!?][)\]"'\u2019\u201d]*(?=\s)|\n/gm)].at(-1);
  const kept = last ? text.slice(0, last.index + (last[0] === '\n' ? 0 : last[0].length)).trimEnd() : '';
  return { text: kept ? `${kept}\n\n${CUT_SHORT}` : CUT_SHORT, cut: true };
}
