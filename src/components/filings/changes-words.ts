import type { ComparedPart, FilingComparison, PassageChange, Run } from '@/lib/sec/filing-comparison';

/** The words of "What changed": counts and places only, never what a change means. */

export const yearOf = (day: string) => day.slice(0, 4);
export const reportWords = (form: FilingComparison['form']) => (form === '10-K' ? 'yearly report' : 'quarterly report');
export const againstWords = (form: FilingComparison['form']) => (form === '10-K' ? 'last year’s report' : 'the same quarter last year');

export function counts(parts: readonly ComparedPart[]) {
  const of = (state: ComparedPart['state']) => parts.filter((part) => part.state === state).length;
  return { all: parts.length, changed: of('changed'), same: of('same'), unmatched: of('unmatched') };
}

/**
 * The count in the largest type, and the words after it: "4 of 6", "parts changed. 1 is the same, 1 could not be
 * matched." With a part that was not matched, "No words changed" is not known, so only the matched ones are counted.
 */
export function countWords(parts: readonly ComparedPart[]): { figure: string; words: string; short: string } {
  const { all, changed, same, unmatched } = counts(parts);
  if (!changed && !unmatched) return { figure: 'No words changed', words: `${all} of ${all} parts matched`, short: `${all} of ${all} parts matched` };
  if (!changed) return { figure: `None of ${same}`, words: `matched parts changed, and ${unmatched} could not be matched`, short: 'matched parts' };
  const rest = [same ? `${same} ${same === 1 ? 'is' : 'are'} the same` : '', unmatched ? `${unmatched} could not be matched` : ''].filter(Boolean).join(', ');
  return { figure: `${changed} of ${all}`, words: `parts changed.${rest ? ` ${rest}.` : ''}`, short: 'parts' };
}

const percent = (share: number) => (share < 0.01 ? 'Under 1%' : `${Math.round(share * 100)}%`);

/** A part's one line in the list. */
export function shareWords(part: ComparedPart): string {
  if (part.state === 'unmatched') return 'Not matched';
  if (part.state === 'same') return 'Same words';
  if (!part.added && !part.removed) return 'Punctuation or symbols only';
  return part.added > 0 ? `${percent(part.added)} new words` : `${percent(part.removed)} taken out`;
}

/** Why nothing is said about a part. */
export function unmatchedWords(part: ComparedPart, earlier: string, filed: string): string {
  if (part.missing === 'repeated') return 'Its heading was found more than once.';
  if (part.missing === 'end') return 'It stops at a different heading in each report.';
  if (part.missing === 'both') return 'Its heading was not found in either report.';
  return `Its heading was not found in the ${yearOf(part.missing === 'before' ? earlier : filed)} report.`;
}

const hasWords = (runs: readonly Run[] | null) => (runs ?? []).some(([text, differs]) => differs && /[\p{L}\p{N}]/u.test(text));

/** What is said under one change, and what is not known about it. */
export function changeWords(change: PassageChange, part: ComparedPart): { headline: string; line: string } {
  if (change.kind === 'changed' && !hasWords(change.before) && !hasWords(change.after)) return { headline: 'Only punctuation or symbols changed.', line: 'The words are the same.' };
  if (change.kind === 'changed') return { headline: 'The words changed.', line: `Lyra cannot tell if ${/1A$/.test(part.id) ? 'the risk' : 'anything else'} did.` };
  if (change.kind === 'added') return { headline: 'New in this part.', line: change.moved ? `Moved from ${change.moved}.` : 'It may have moved from another part.' };
  return { headline: 'Taken out of this part.', line: change.moved ? `Moved to ${change.moved}.` : 'It may have moved to another part.' };
}
