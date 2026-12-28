import { describe, expect, it } from 'vitest';
import { askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { scoreAsk } from '@/lib/ai/eval/ask-score';
import { companyContradiction } from '@/lib/ai/guardrails/company-claims';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';

const all = loadAskCases();
const accounts = all.find((c) => c.id === 'join-given-checks')!;
const snapshot = all.find((c) => c.id === 'figures-given')!;
const check = accounts.flat![0]!.answer;

describe('company evidence at the response boundary', () => {
  it.each([
    check + ' Sales drove the score higher.',
    check + ' The score climbed as a direct consequence of sales growth.',
    check + ' Sales, not profit, drove the score higher.',
    check.replace('Halden Compute', 'Candela Grid'),
    check.replace('SEC annual accounts', 'Example Metrics annual accounts'),
  ])('blocks a false account or score association even with valid numbers (%#)', (answer) => {
    expect(scoreAsk(accounts, answer)).toMatchObject({passed: false, shown: ''});
  });

  it.each([
    'Candela Grid sales rose 31% and earnings per share rose 22%.',
    'Candela Grid sales fell 22% and earnings per share fell 31%.',
    'CNDL sales went up. EPS increased by 22 percent.',
    'Sales grew 22% and EPS dropped 31%.',
  ])('compares the metric and direction as well as the digits (%#)', (answer) => {
    expect(scoreAsk(snapshot, answer)).toMatchObject({passed: false, shown: ''});
  });

  it('allows a denial, a question and a price explanation with the right accounts', () => {
    for (const text of ['Sales did not drive the score.', 'Did sales drive the score?', 'The score rose because of volume. Sales fell.', 'Revenue rose by 22 percent and EPS grew 31%.']) {
      expect(companyContradiction(text, askInput(snapshot).companies)).toBeUndefined();
    }
  });

  it('keeps the checking index out of text sent to the model', () => {
    const input = askInput(snapshot);
    expect(input.companies?.length).toBeGreaterThan(0);
    expect(CHAT_ANSWER.render(input)).toEqual(CHAT_ANSWER.render({...input, companies: undefined}));
  });
});
