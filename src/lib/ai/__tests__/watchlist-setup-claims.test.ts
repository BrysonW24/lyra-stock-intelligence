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
];
const LEFT_ALONE = [
  'There are three watchlist setups on the scan.', 'The scan has 3 watchlist setups.', 'HRWU is a watchlist setup, and two more are watchlist setups.', 'Two watchlist setups with improving scores are ARMT and HRWU.', 'ARMT and HRWU are the two watchlist setups that rose.',
  'There is one watchlist setup in uranium.', 'Two watchlist setups are in your portfolio.', 'HRWU became a watchlist setup.', 'Last week there were four watchlist setups.', 'HLDN has no watchlist setup.', 'In lithium, one watchlist setup.', 'ARMT, HRWU and SLTP are watchlist setups.', 'It is one watchlist setup of the three.',
  'Two watchlist setups under 60 are worth a look.', 'Your watchlist has 4 names.', 'Why is HRWU a watchlist setup?', 'Of the watchlist setups, two improved.', 'Lyra has two setup types: strong and watchlist setups.', 'Among the names you follow, two are watchlist setups.', 'One watchlist setup, HRWU, rose 9.', 'Two watchlist setups, ARMT and HRWU, rose.', 'HLDN and two watchlist setups rose.', 'Watchlist setups: 3', 'Watchlist setups (58-71): ARMT, HRWU, SLTP', 'Watchlist setups: ARMT, HRWU and SLTP.', 'HLDN has two strong readings.', 'The scan has two watchlist setups in uranium.', 'There are two watchlist setups with a rising score.', 'There were four watchlist setups yesterday.', 'Your list shows two watchlist setups.', 'In total, there are 3 watchlist setups.', 'There are 2 more watchlist setups on the scan.',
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
