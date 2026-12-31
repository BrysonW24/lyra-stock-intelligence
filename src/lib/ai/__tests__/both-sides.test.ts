/** A read of one company carries a fact, what goes the other way and what to check next, all from stored evidence. */
import { describe, expect, it } from 'vitest';
import { sidesOf, withBothSides } from '@/lib/ai/both-sides';
import type { CompanyResearch, ResearchLine } from '@/lib/ai/company-research';
import { companyLines, type CompanyFacts } from '@/lib/ai/company-research-live';
import { askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import type { AnnualFigures } from '@/lib/sec/parse';

const sound: AnnualFigures = {
  form: '10-K', periodEnd: '2026-06-30', filed: '2026-08-20', revenue: 100, revenueGrowth: 8, grossMargin: 40, operatingMargin: 12,
  netIncome: 10, freeCashFlow: 5, longTermDebt: 4, cash: 20, sharesGrowth: 1,
};
const accounts = (figures: AnnualFigures) => companyLines('HLDN', Date.parse('2026-12-19T01:00:00Z'), { accounts: { symbol: 'HLDN', name: 'Halden', state: 'ok', figures } } as unknown as CompanyFacts);
const scan = (points: string): ResearchLine => ({ title: 'Score changes', detail: `HLDN ${points} points.`, more: ['Of 4 other names with comparable scores, 1 rose.', 'Lyra daily close 2026-12-18.'] });
const theme: ResearchLine[] = [{ title: 'Theme notes, June 2026', detail: 'Data centres.' }, { title: 'What could weaken the theme', detail: 'Orders for new sites slow.' }];
const sides = (...lines: ResearchLine[]) => sidesOf([{ symbol: 'HLDN', lines }]);
const burning = sides(scan('+4'), ...accounts({ ...sound, freeCashFlow: -5 }), ...theme);
const ASKED = 'How is HLDN doing?';
const OTHER = "The other side: In HLDN's SEC annual accounts for the year to 30 Jun 2026, it did not bring in more cash than it spent.";
const NEXT = "What to check next: Whether HLDN's next annual accounts show more cash coming in than going out.";

describe('what an answer left out', () => {
  it('is added from the stored accounts, after the answer', () => {
    expect(withBothSides('HLDN scores 82, up 4 points.', ASKED, burning)).toEqual({
      text: `HLDN scores 82, up 4 points.\n\n${OTHER}\n${NEXT}`, added: ['other_side', 'next_check'],
    });
  });

  it('adds the day\'s change only to an answer with no figure in it', () => {
    expect(withBothSides('HLDN looks firm.', ASKED, burning).text).toContain("From the scan: HLDN's score rose 4 points (Lyra daily close 2026-12-18).");
  });

  it('is not repeated when the answer already says it', () => {
    const whole = 'HLDN scores 82, up 4. It spent more cash than it brought in, so cash is the gap. Its next annual accounts are the thing to check.';
    expect(withBothSides(whole, ASKED, burning)).toEqual({ text: whole, added: [] });
  });

  it('names every check that failed, even when the answer gives one', () => {
    const two = sides(...accounts({ ...sound, freeCashFlow: -5, netIncome: -1 }));
    const { text } = withBothSides('HLDN scores 82. It made a loss.', ASKED, two);
    expect(text).toContain('it did not make a profit, and it did not bring in more cash than it spent.');
  });
});

describe('which side is the other one', () => {
  it('is what went right when the score fell', () => {
    const { text } = withBothSides('HLDN scores 40, down 9.', ASKED, sides(scan('-9'), ...accounts({ ...sound, freeCashFlow: -5 })));
    expect(text).toContain('The other side: HLDN: Sales rose 8%');
    expect(text).toContain('filed 20 Aug 2026.');
    expect(text).not.toContain('did not bring in');
  });

  it('is the theme\'s own weak point, with its month, when every check passed', () => {
    expect(withBothSides('HLDN scores 82.', ASKED, sides(...accounts(sound), ...theme)).text)
      .toContain("Lyra's theme notes of June 2026 say what could weaken it: Orders for new sites slow.");
  });

  it('is nothing when Lyra holds nothing, and it never says so as good news', () => {
    expect(sides(...accounts(sound))).toBeNull();
    expect(sides(scan('-3'), ...accounts({ ...sound, revenueGrowth: -2 }))).toBeNull();
    expect(withBothSides('HLDN scores 82.', ASKED, null)).toEqual({ text: 'HLDN scores 82.', added: [] });
  });

  it('is left out for two companies at once', () => {
    const one: CompanyResearch = { symbol: 'HLDN', lines: accounts({ ...sound, freeCashFlow: -5 }) };
    expect(sidesOf([one, { ...one, symbol: 'OTHR' }])).toBeNull();
  });
});

describe('an answer that stays as it was', () => {
  it.each(["What is HLDN's score?", 'When does HLDN report?', 'What does RSI mean?', 'Add HLDN to my watchlist'])('to a one-fact question: %s', (question) => {
    expect(withBothSides('It is 82.', question, burning).added).toEqual([]);
  });

  it.each(["I can't tell you whether to buy it.", 'Sorry, I cannot give advice.', 'Lyra does not have that.'])('when it refuses: %s', (text) => {
    expect(withBothSides(text, ASKED, burning).added).toEqual([]);
  });
});

it('reaches the reader through the answer check, and never the prompt', () => {
  const input = { ...askInput(loadAskCases().find((one) => one.id === 'join-given-checks')!), conversation: [{ role: 'user' as const, content: ASKED }] };
  const rendered = CHAT_ANSWER.render({ ...input, sides: burning });
  expect(rendered).toEqual(CHAT_ANSWER.render(input));
  const checked = CHAT_ANSWER.check('HLDN scores 82.', { ...input, sides: burning }, rendered);
  expect(checked.status).toBe('ok');
  expect(checked.value?.text).toContain(OTHER);
  expect(checked.value?.text).toContain(NEXT);
});
