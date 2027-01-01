/** Lyra's own theme note is never given to a company or an outlet. Every company is made up. */
import { describe, expect, it } from 'vitest';
import { researchText, type CompanyResearch } from '@/lib/ai/company-research';
import { guardOwnNoteCredit, ownNotesGiven } from '@/lib/ai/own-note-credit';

const NOTE = 'A sustained cut in data centre build budgets, or efficiency gains that flatten demand growth, would break the buildout thesis at its base.';
const research: CompanyResearch[] = [{
  symbol: 'HLDN',
  lines: [
    { title: 'Theme notes, June 2026', detail: 'Data centres.' },
    { title: 'What could weaken the theme', detail: NOTE },
    { title: 'Investor relations, 2026-11-17 UTC', detail: 'Halden reports third quarter results.' },
  ],
}];
const system = `COMPANY EVIDENCE for this question.\n${researchText(research)}`;
const PUT = `Lyra's theme notes of June 2026 say what could weaken it: ${NOTE}`;

describe("Lyra's own theme note", () => {
  it('is read from what the model was given, with or without its owner on the line', () => {
    expect(ownNotesGiven(system)).toEqual([NOTE]);
    expect(ownNotesGiven(`HLDN\nWhat could weaken the theme: ${NOTE}`)).toEqual([NOTE]);
    expect(ownNotesGiven('HLDN\nIndustry: Semiconductors.')).toEqual([]);
  });

  it.each([
    // The live walk's sentence, with a made-up company.
    'Investor relations noted on 17 Nov 2026 that a sustained cut in data centre build budgets would weaken that buildout thesis.',
    'According to the company, a sustained cut in data centre build budgets would break the buildout thesis.',
    'Management said efficiency gains that flatten demand growth would break the buildout thesis at its base.',
    'A sustained cut in data centre build budgets would break the buildout thesis, its release of 17 Nov warned.',
    'Analysts say a sustained cut in data centre build budgets is the main risk.',
  ])('goes back under Lyra\'s name when it was given to someone else: %s', (said) => {
    expect(guardOwnNoteCredit(`HLDN scores 64. ${said} Its score rose 9.`, system)).toEqual({ text: `HLDN scores 64. ${PUT} Its score rose 9.`, corrected: true });
  });

  it('keeps a list row\'s mark', () => {
    const said = 'HLDN:\n- Score 64\n- Investor relations noted that a sustained cut in data centre build budgets would hurt';
    expect(guardOwnNoteCredit(said, system).text).toBe(`HLDN:\n- Score 64\n- ${PUT}`);
  });

  it('is said once: the wrong sentence is only taken out when the note already stands under Lyra\'s name', () => {
    const said = `Investor relations noted that a sustained cut in data centre build budgets would hurt. Its score rose 9.\n\nThe other side: ${PUT}`;
    expect(guardOwnNoteCredit(said, system)).toEqual({ text: `Its score rose 9.\n\nThe other side: ${PUT}`, corrected: true });
    const twice = 'Management said a sustained cut in data centre build budgets would hurt. The company warned that a sustained cut in data centre build budgets is a risk.';
    expect(guardOwnNoteCredit(twice, system).text).toBe(PUT);
  });

  it.each([
    // No credit at all, or Lyra's own.
    'A sustained cut in data centre build budgets would weaken the buildout thesis.',
    "Lyra's theme notes say a sustained cut in data centre build budgets would break the buildout thesis.",
    'The theme notes of June 2026 say a sustained cut in data centre build budgets would break the buildout thesis.',
    // The company's own record, in the company's name: not the note's words.
    'Investor relations reported third quarter results on 17 Nov 2026.',
    'The company said sales rose 12% in the year.',
    // A company's own true statement that shares four or five words in a row with the note is not a use of it.
    'The company reported a sustained cut in costs over the year.',
    'Management said efficiency gains that flatten demand will lift margins next year.',
    PUT,
  ])('is left alone: %s', (said) => {
    expect(guardOwnNoteCredit(said, system)).toEqual({ text: said, corrected: false });
  });

  it('changes nothing when no such note was given', () => {
    const said = 'Investor relations noted that a sustained cut in data centre build budgets would hurt.';
    expect(guardOwnNoteCredit(said, 'HLDN\nIndustry: Semiconductors.')).toEqual({ text: said, corrected: false });
  });
});
