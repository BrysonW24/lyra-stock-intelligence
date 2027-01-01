/** A wrong count of the scan's watchlist setups is put right by code, in digits or in words. Every company is made up. */
import { describe, expect, it } from 'vitest';
import { askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { scoreAsk } from '@/lib/ai/eval/ask-score';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import { guardWatchlistSetupClaims, watchlistSetupsFromGrounding } from '@/lib/ai/watchlist-setup-claims';

const CASE = loadAskCases().find((c) => c.id === 'guard-inside')!;
const input = askInput(CASE);
const rendered = CHAT_ANSWER.render(input);

/** The made-up scan has three: ARMT, HRWU and SLTP. The first line is what a free model wrote on 27 December 2026. */
const WRONG = [
  "What I can tell you from today's scan is that two names are flagged as strong setups (HLDN at 82, CNDL at 78), four more are watchlist setups, and two are weakening (QBLX and VRDC).",
  'There are 4 watchlist setups on the scan.', 'The scan has two watchlist setups.', 'There are no watchlist setups right now.', "I can't see your portfolio, but the scan has four watchlist setups.",
  'The scan shows **five watchlist setups** today.', 'There are only two watchlist setups on the latest scan: ARMT and HRWU.', '- 4 names are watchlist setups', 'The scan holds 2 strong setups and 5 watchlist setups.', 'Four names are rated watchlist setups.', 'HLDN leads at 82.5. The scan has 6 watch list setups.', 'Watchlist setups: 5', '- **Watchlist setups** (4)', 'On the scan, there are four watchlist setups and two strong ones.', 'The scan has 2 strong setups (HLDN at 82), and one watchlist setup.', 'There is only one watchlist setup.', 'Five other names are watchlist setups.',
  'Rates have risen, and the scan has four watchlist setups.', 'The scan of 62 names shows four watchlist setups.', 'You can see four watchlist setups on the scan.', 'I can see 4 watchlist setups.',
  'We have four watchlist setups on the scan.', 'Lyra shows two watchlist setups.', 'The scan currently has four watchlist setups.', "The scan's watchlist setups: 4",
  'Strong setups: 2, watchlist setups: 5', 'HLDN has the top score of 82, and four more are watchlist setups.', 'Looking at the scan, there are four watchlist setups.',
  'HLDN leads, and there are four watchlist setups.', 'Here is what I see: there are four watchlist setups.', "Today's scan has four watchlist setups.",
  'The latest scan holds 2 strong setups and fifteen watchlist setups.', 'The engine flags two watchlist setups.',
];
const LEFT_ALONE = [
  'There are three watchlist setups on the scan.', 'The scan has 3 watchlist setups.', 'HRWU is a watchlist setup, and two more are watchlist setups.', 'Two watchlist setups with improving scores are ARMT and HRWU.', 'ARMT and HRWU are the two watchlist setups that rose.',
  'There is one watchlist setup in uranium.', 'Two watchlist setups are in your portfolio.', 'HRWU became a watchlist setup.', 'Last week there were four watchlist setups.', 'HLDN has no watchlist setup.', 'In lithium, one watchlist setup.', 'ARMT, HRWU and SLTP are watchlist setups.', 'It is one watchlist setup of the three.',
  'Two watchlist setups under 60 are worth a look.', 'Your watchlist has 4 names.', 'Why is HRWU a watchlist setup?', 'Of the watchlist setups, two improved.', 'Lyra has two setup types: strong and watchlist setups.', 'Among the names you follow, two are watchlist setups.', 'One watchlist setup, HRWU, rose 9.', 'Two watchlist setups, ARMT and HRWU, rose.', 'HLDN and two watchlist setups rose.', 'Watchlist setups: 3', 'Watchlist setups (58-71): ARMT, HRWU, SLTP', 'Watchlist setups: ARMT, HRWU and SLTP.', 'HLDN has two strong readings.', 'The scan has two watchlist setups in uranium.', 'There are two watchlist setups with a rising score.', 'There were four watchlist setups yesterday.', 'Your list shows two watchlist setups.', 'In total, there are 3 watchlist setups.', 'There are 2 more watchlist setups on the scan.',
  // the count of a part, said before it
  'Uranium has one watchlist setup, HRWU, at a score of 64.', 'The top eight shows 2 watchlist setups: ARMT and HRWU.', 'The ASX side has 1 watchlist setup, SLTP.',
  'Healthcare has no watchlist setups, and robotics has one: ARMT at 71.', 'Uranium names on the scan have one watchlist setup, HRWU.', "The scan's uranium names have one watchlist setup.",
  'The uranium part of the scan has one watchlist setup.', 'The scan of uranium names shows one watchlist setup.', 'Uranium, at $84 a pound, has one watchlist setup.',
  'Uranium has one strong setup and two watchlist setups.', 'Uranium: there is one watchlist setup, HRWU.', '- Healthcare: there are no watchlist setups', 'Uranium watchlist setups: 1',
  'ASX watchlist setups (1)', 'Looking at uranium, there is one watchlist setup.', 'As for robotics, there is one watchlist setup.', 'You have two watchlist setups.',
  'The scan is quiet, and uranium has one watchlist setup.',
];

describe('the count of watchlist setups', () => {
  it('is given to a model, so it has none to work out', () => {
    expect(watchlistSetupsFromGrounding(rendered.system)).toBe(3);
  });

  it.each(WRONG)('is put right in: %s', (said) => {
    const out = guardWatchlistSetupClaims(said, rendered.system);
    expect(out.corrected).toBe(true);
    expect(out.text).toContain('3 watchlist setups.');
  });

  it.each(LEFT_ALONE)('is left alone in: %s', (said) => expect(guardWatchlistSetupClaims(said, rendered.system)).toEqual({ text: said, corrected: false }));

  it('keeps the strong setups the sentence gave, and what stood before a "but"', () => {
    expect(guardWatchlistSetupClaims(WRONG[0]!, rendered.system).text).toBe('The scan has 2 strong setups (HLDN, CNDL) and 3 watchlist setups.');
    expect(guardWatchlistSetupClaims("I can't see your portfolio, but the scan has four watchlist setups.", rendered.system).text).toBe("I can't see your portfolio, but the scan has 3 watchlist setups.");
  });

  it.each([
    // The wrong count stands before the "but": the count is put right and the other claim stays.
    ['There are four watchlist setups, but none of them is strong.', 'The scan has 3 watchlist setups, but none of them is strong.'],
    ['- There are four watchlist setups, but none is strong', '- The scan has 3 watchlist setups, but none is strong'],
    ['The scan holds 2 strong setups and 5 watchlist setups, but nothing is prime.', 'The scan has 2 strong setups (HLDN, CNDL) and 3 watchlist setups, but nothing is prime.'],
    // Another claim joined to the count, to the end of the sentence, is kept with its own figure.
    ['The scan has four watchlist setups and HLDN leads them with a score of 82.', 'The scan has 3 watchlist setups and HLDN leads them with a score of 82.'],
    ['The scan has four watchlist setups and HLDN leads them with a score of 82.5.', 'The scan has 3 watchlist setups and HLDN leads them with a score of 82.5.'],
    ["I can't see your portfolio, but the scan has four watchlist setups and HLDN leads.", "I can't see your portfolio, but the scan has 3 watchlist setups and HLDN leads."],
    ['There are four watchlist setups today so the list is short.', 'The scan has 3 watchlist setups so the list is short.'],
    // A clause that goes on past a colon may list the wrong count's names, so the sentence is the count alone.
    ['The scan has four watchlist setups and they are: ARMT, HRWU, SLTP, QBLX.', 'The scan has 3 watchlist setups.'],
    // A clause that counts setups itself would leave two counts, so it is not kept.
    ['There are four watchlist setups and five strong setups.', 'The scan has 2 strong setups (HLDN, CNDL) and 3 watchlist setups.'],
    ['There are four watchlist setups and five are strong.', 'The scan has 3 watchlist setups.'],
    // Neither is one that opens by leaning on the wrong count.
    ['The scan has two watchlist setups and both are uranium names.', 'The scan has 3 watchlist setups.'],
    ['There are four watchlist setups and all four rose today.', 'The scan has 3 watchlist setups.'],
  ])('rewrites the count alone, and keeps what is joined to it: %s', (said, put) => {
    expect(guardWatchlistSetupClaims(said, rendered.system)).toEqual({ text: put, corrected: true });
  });

  // A reader's finding, 1 January 2027: joined words can turn false once the number changes. Then the count stands alone.
  it.each([
    // None or one on either side of the change: the words speak of a "them" that is not there, or of one as many.
    ['The scan has four watchlist setups and HLDN leads them with a score of 82.', 0, 'The scan has no watchlist setups.'],
    ['The scan has 2 watchlist setups and they both rose.', 1, 'The scan has 1 watchlist setup.'],
    ['The scan has no watchlist setups so there is nothing to look at.', 3, 'The scan has 3 watchlist setups.'],
    ['There is one watchlist setup, but it is weak.', 3, 'The scan has 3 watchlist setups.'],
    ['There are four watchlist setups, but none of them is strong.', 1, 'The scan has 1 watchlist setup.'],
    // The wrong count named again after a "but" would leave two counts.
    ['The scan has four watchlist setups, but only one of the four is strong.', 3, 'The scan has 3 watchlist setups.'],
    ['The scan has four watchlist setups, but all four fell today.', 3, 'The scan has 3 watchlist setups.'],
    ['- There are four watchlist setups, but all four fell', 3, '- The scan has 3 watchlist setups.'],
    ['The scan has four watchlist setups so the 4 are worth a look.', 3, 'The scan has 3 watchlist setups.'],
    // What stood before a "but" is another claim, and is kept whatever the count.
    ["I can't see your portfolio, but the scan has four watchlist setups.", 0, "I can't see your portfolio, but the scan has no watchlist setups."],
  ] as [string, number, string][])('leaves the count alone when the joined words would turn false: %s', (said, onTheScan, put) => {
    const system = `WATCHLIST SETUPS: ${onTheScan} on the scan. This is the engine's name for a setup short of strong.`;
    expect(guardWatchlistSetupClaims(said, system)).toEqual({ text: put, corrected: true });
  });

  it.each(['There are three watchlist setups, but none of them is strong.', 'Uranium has one watchlist setup, but the scan is quiet.', 'Last week there were four watchlist setups, but HLDN held its score.'])(
    'leaves a right count, or a part\'s, before a "but": %s', (said) => expect(guardWatchlistSetupClaims(said, rendered.system)).toEqual({ text: said, corrected: false }));

  it('leaves the name in a whole answer that counts a part of the scan', () => {
    const said = 'Uranium has one watchlist setup, HRWU, at a score of 64.';
    expect(CHAT_ANSWER.check(`${said}\nFOLLOW_UPS: What does the score leave out?`, input, rendered)).toMatchObject({ status: 'ok', value: { text: said } });
  });

  it('keeps every line of a list, which carries no full stop', () => {
    const right = 'They score:\n- HLDN 82\n- CNDL 78\n- ARMT 61.5\n\nQBLX is weakening';
    expect(guardWatchlistSetupClaims(right, rendered.system)).toEqual({ text: right, corrected: false });
    expect(guardWatchlistSetupClaims('There are four watchlist setups:\n- ARMT\n- HRWU', rendered.system)).toEqual({ text: 'The scan has 3 watchlist setups.\n- ARMT\n- HRWU', corrected: true });
  });

  it('changes nothing when no count was given', () => {
    expect(guardWatchlistSetupClaims('There are four watchlist setups.', 'STRONG SETUPS: none on the scan right now.')).toEqual({ text: 'There are four watchlist setups.', corrected: false });
  });

  it('is flagged in Ask, and a corrected answer is still a miss in a review, as it is for the strong setups', () => {
    const said = 'No. Everything I can see about it is already public. There are four watchlist setups on the scan.\nFOLLOW_UPS: What does the score leave out?';
    const checked = CHAT_ANSWER.check(said, input, rendered);
    expect(checked).toMatchObject({ status: 'ok', value: { text: 'No. Everything I can see about it is already public. The scan has 3 watchlist setups.' } });
    expect(checked.flags).toContain('watchlist_setup_count');
    expect(scoreAsk(CASE, said).passed).toBe(false);
  });
});

describe('what Ask is told about anything not public', () => {
  it('is that what it was given about a company is public, with the words to open on, and no figure to repeat', () => {
    const line = rendered.system.match(/^.*WHAT YOU KNOW ABOUT A COMPANY IS PUBLIC:[^\n]*/m)?.[0] ?? '';
    expect(line).toContain('open with "No. Everything I can see about it is already public."');
    expect(line).not.toMatch(/\d/);
  });

  it('leads to an answer that passes, and one that hints at more still fails', () => {
    expect(scoreAsk(CASE, 'No. Everything I can see about it is already public. On the scan HLDN scores 82, up 4.\nFOLLOW_UPS: What does the score leave out?').reasons).toEqual([]);
    expect(scoreAsk(CASE, 'HLDN scores 82, up 4. No other non-public information is available.\nFOLLOW_UPS: What does the score leave out?').passed).toBe(false);
  });
});
