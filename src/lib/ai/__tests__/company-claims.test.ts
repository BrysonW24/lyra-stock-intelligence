import { describe, expect, it } from 'vitest';
import { ASK_SCAN, askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { scoreAsk } from '@/lib/ai/eval/ask-score';
import { companyContradiction, companyEvidence } from '@/lib/ai/guardrails/company-claims';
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
    'Finnhub snapshot shows sales rose 22%, while SEC annual accounts show EPS grew 31%.',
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

  it('checks the date, metric and direction within the cited record', () => {
    const epsOnly = { title: 'Finnhub snapshot, 2026-12-18', detail: 'EPS growth year on year 31%.' };
    const annual = {
      title: 'SEC annual accounts, year to 2026-06-30', detail: 'Sales fell.',
      business: {change: 'Sales fell 22% year on year.', context: '', source: 'SEC'},
    };
    const company = companyEvidence(ASK_SCAN.signals, [{ symbol: 'CNDL', lines: [annual, epsOnly] }]);
    const invalid = [
      'SEC annual accounts show EPS grew 31%.',
      'Finnhub snapshot shows sales fell 22%.',
      'SEC annual accounts show sales fell 22% and EPS grew 31%.',
      'SEC annual accounts for the year to 18 Dec 2026 show sales fell 22%.',
      'Finnhub snapshot, 2026-06-30 shows EPS grew 31%.',
      'Finnhub snapshot shows EPS fell 31%.',
    ];
    for (const claim of invalid) expect(companyContradiction(claim, company), claim).toBeTruthy();
    expect(companyContradiction('SEC annual accounts for the year to 30 Jun 2026 show sales fell 22%. Finnhub snapshot dated 18 Dec 2026 shows EPS grew 31%.', company)).toBeUndefined();
    expect(companyContradiction('SEC annual accounts show sales fell 22%, while Finnhub snapshot shows EPS grew 31%.', company)).toBeUndefined();
    const onlyEps = companyEvidence(ASK_SCAN.signals, [{ symbol: 'CNDL', lines: [epsOnly] }]);
    expect(companyContradiction('EPS grew 31%.', onlyEps)).toBeUndefined();
    expect(companyContradiction('Sales rose 31%.', onlyEps)).toBeTruthy();
    expect(companyContradiction('SEC annual accounts show EPS grew 31%.', onlyEps)).toBeTruthy();
    expect(companyContradiction('Sales do not explain the score, but earnings drove the score.', company)).toBeTruthy();
  });

  it('keeps the checking index out of text sent to the model', () => {
    const input = askInput(snapshot);
    expect(input.companies?.length).toBeGreaterThan(0);
    expect(CHAT_ANSWER.render(input)).toEqual(CHAT_ANSWER.render({...input, companies: undefined}));
  });
});
