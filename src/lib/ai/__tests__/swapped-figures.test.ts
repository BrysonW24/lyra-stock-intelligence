import { expect, it } from 'vitest';
import { companyContradiction, companyEvidence } from '@/lib/ai/guardrails/company-claims';
import { demoDashboardData } from '@/lib/demo-data';

const base = { ...demoDashboardData.signals[0]!, sample: false, priceDay: '2026-12-11', priceFinal: true, close: 100, priceChange1d: 1 };
const sec = (change: string) => ({ title: 'SEC annual accounts, year to 2026-06-30', detail: change, business: { change, context: '', source: 'SEC' } });
const snapshot = (sales: number, eps: number) => ({ title: 'Finnhub snapshot, 2026-12-10', detail: `Revenue growth year on year ${sales}%. EPS growth year on year ${eps}%.` });

const companies = companyEvidence([
  { ...base, symbol: 'NVDA', companyName: 'NVIDIA Corporation', score: 48 },
  { ...base, symbol: 'AMD', companyName: 'Advanced Micro Devices', score: 73 },
  { ...base, symbol: 'MU', companyName: 'Micron Technology, Inc.', score: 61 },
  { ...base, symbol: 'DELL', companyName: 'Dell Technologies', score: 55 },
  { ...base, symbol: 'ARM', companyName: 'Arm Holdings', score: 66 },
  { ...base, symbol: 'WDAY', companyName: 'Workday', score: 44 },
], [
  { symbol: 'NVDA', lines: [snapshot(5.2, 12)] },
  { symbol: 'AMD', lines: [snapshot(22, 31), sec('Sales rose 14% year on year.')] },
  { symbol: 'MU', lines: [snapshot(-9, -40)] },
]);

const GROWTH = 'company growth contradicts the dated figures';
const SCORE = 'score belongs to another company';

it.each([
  ['NVDA sales rose 22% while AMD sales rose 5.2%.', GROWTH],
  ['NVDA sales rose 5.2% while AMD sales rose 5.2%.', GROWTH],
  ['NVDA\u2019s sales rose 5.2% and AMD\u2019s rose 12%.', GROWTH],
  ['NVDA\u2019s revenue grew 5.2%, compared with AMD\u2019s 5.2%.', GROWTH],
  ['NVDA sales rose 5.2%, AMD 12%.', GROWTH],
  ['Nvidia sales rose 22%, while Micron sales fell 9%.', GROWTH],
  ['Nvidia sales rose 5.2%, while Micron sales rose 9%.', GROWTH],
  ['Sales rose 22% at NVDA and 5.2% at AMD.', GROWTH],
  ['Sales rose 5.2% at NVDA and fell 22% at AMD.', GROWTH],
  ['Sales grew 5.2% for NVDA, versus 5.2% for AMD.', GROWTH],
  ['NVDA and AMD sales rose 22% and 5.2%, respectively.', GROWTH],
  ['NVDA, AMD and Micron EPS grew 12%, 31% and 40%.', GROWTH],
  ['NVDA: sales rose 22%; AMD: sales rose 5.2%.', GROWTH],
  ['NVDA\u2019s sales growth is 22%, while AMD\u2019s is 5.2%.', GROWTH],
  ['Sales growth: NVDA 22%, AMD 5.2%.', GROWTH],
  ['NVDA sales rose 5.2% and EPS grew 31%, while AMD sales rose 22%.', GROWTH],
  ['NVDA EPS grew 31% and AMD EPS grew 12%.', GROWTH],
  ['Unlike AMD, NVDA sales rose 22%.', GROWTH],
  ['AMD\u2019s SEC annual accounts show sales rose 22%, while NVDA sales rose 5.2%.', GROWTH],
  ['SEC annual accounts show AMD sales rose 22%, while NVDA sales rose 5.2%.', GROWTH],
  ['NVDA\u2019s SEC annual accounts show sales rose 5.2%, while AMD sales rose 22%.', 'unverified company source'],
  ['NVDA has a score of 73, while AMD has a score of 48.', SCORE],
  ['NVDA\u2019s score is 48 and AMD\u2019s is 48.', SCORE],
  ['Nvidia\u2019s score is 61, and Micron\u2019s score is 48.', SCORE],
  ['The score is 73 for NVDA and 48 for AMD.', SCORE],
  ['Scores: NVDA 73, AMD 48.', SCORE],
  ['NVDA scores 48, while DELL scores 73.', SCORE],
  ['NVDA\u2019s score of 73 is higher than AMD\u2019s score of 48.', SCORE],
  ['NVDA\u2019s score of 48 is lower than AMD\u2019s 48.', SCORE],
  ['NVDA\u2019s score of 73 is higher than Micron\u2019s.', SCORE],
  ['NVDA\u2019s score of 73 is above AMD\u2019s 48.', SCORE],
  ['AMD\u2019s score is 48, 25 points above NVDA\u2019s 73.', SCORE],
  ['NVDA scores 73 compared with 48 for AMD.', SCORE],
  ['NVDA scores 73 (AMD: 48).', SCORE],
  ['NVDA\u2019s sales growth of 5.2% is lower than AMD\u2019s 5.2%.', GROWTH],
  ['In its latest year NVDA sales fell 9%, while Micron\u2019s rose 5.2%.', GROWTH],
  ['NVDA sales rose 5.2% over the last 12 months, versus AMD\u2019s 20%.', GROWTH],
])('stops %s', (claim, reason) => {
  expect(companyContradiction(claim, companies)).toBe(reason);
});

it.each([
  'NVDA sales rose 5.2% while AMD sales rose 22%.',
  'NVDA sales rose 5% while AMD sales rose 22%.',
  'NVDA\u2019s sales rose 5.2% and AMD\u2019s rose 22%.',
  'NVDA\u2019s revenue grew 5.2%, compared with AMD\u2019s 22%.',
  'NVDA sales rose 5.2%, AMD 22%.',
  'Nvidia sales rose 5.2%, while Micron sales fell 9%.',
  'Sales rose 5.2% at NVDA and 22% at AMD, but fell 9% at Micron.',
  'NVDA and AMD sales rose 5.2% and 22%, respectively.',
  'NVDA: sales rose 5.2%; AMD: sales rose 22%.',
  'Sales growth: NVDA 5.2%, AMD 22%, Micron -9%.',
  'NVDA sales rose 5.2% and EPS grew 12%, while AMD sales rose 22% and EPS grew 31%.',
  'AMD\u2019s SEC annual accounts show sales rose 14%, while its Finnhub snapshot shows sales rose 22% and NVDA sales rose 5.2%.',
  'AMD sales rose 22% (Finnhub snapshot), while NVDA sales rose 5.2% (Finnhub snapshot).',
  'SEC annual accounts for the year to 30 Jun 2026 show AMD sales rose 14%, while Finnhub snapshot, 2026-12-10 shows NVDA sales rose 5.2%.',
  'NVDA has a score of 48, while AMD has a score of 73.',
  'NVDA\u2019s score is 48 and AMD\u2019s is 73.',
  'The score is 48 for NVDA and 73 for AMD.',
  'Scores: NVDA 48, AMD 73.',
  'NVDA\u2019s score of 48 is lower than AMD\u2019s score of 73.',
  'AMD\u2019s score is 73, 25 points above NVDA\u2019s 48.',
  'NVDA\u2019s score of 48 is lower than Micron\u2019s.',
  'NVDA scores 48 (AMD: 73).',
  'NVDA\u2019s sales growth of 5.2% is lower than AMD\u2019s 22%.',
])('keeps the true %s', (claim) => {
  expect(companyContradiction(claim, companies)).toBeUndefined();
});

// The company is not plain, or the figure is not the one Lyra holds.
it.each([
  'NVDA, a rival of AMD, said sales rose 5.2%.',
  'NVDA sales rose 5.2% while AMD rose 3%.',
  'NVDA sales rose 5.2%, and AMD fell 2% on the day.',
  'NVDA\u2019s data centre sales rose 40% and AMD\u2019s rose 57%.',
  'NVDA sales rose 5.2%, on margins of 60%, and AMD\u2019s were 45%.',
  'NVDA and AMD both make chips, and sales rose 8% across the industry.',
  'NVDA sales rose 5.2%, more than DELL sales did.',
  'NVDA sales rose 5.2%, while DELL sales rose 8%.',
  'NVDA sales rose 5% more than AMD sales.',
  'If NVDA sales rose 30%, AMD could lose share.',
  'NVDA\u2019s score was 60 last week, and AMD\u2019s was 70.',
  'NVDA\u2019s score is 48, 25 points below AMD.',
  'NVDA is 48% of the fund and AMD is 20%.',
  'NVDA sales rose 5.2%. AMD\u2019s rose 22%.',
  'NVDA sales rose 5.2%, AMD 1% on the day.',
  'NVDA\u2019s sales rose 5.2% and AMD\u2019s 45% margin held.',
  'NVDA sales rose 5.2%, and AMD\u2019s 20% weight in your fund is the larger.',
  'NVDA sales rose 5.2% and EPS grew 12%, compared with AMD\u2019s 22% and 31%.',
  'Sales growth: NVDA 5.2%, AMD 22%; EPS growth: NVDA 12%, AMD 31%.',
  'NVDA has 3 checks passed and AMD has 4.',
  'NVDA\u2019s score is 48 with 2 checks passed, while AMD has 4.',
  'NVDA has a score of 48, and AMD has 2 filings this month.',
  'NVDA\u2019s score is 48 and its RSI is 55, while AMD\u2019s is 61.',
  'NVDA scores 5 out of 7 checks and AMD scores 6 out of 7.',
  'NVDA score: 48. AMD closed higher.',
  'Did NVDA sales rise 22% and AMD sales rise 5%?',
  'AI sales rose 40% across the industry, NVDA and AMD say.',
  'NVDA\u2019s score of 48 is lower than AMD\u2019s 20-day average of 60.',
  'In its latest year Micron\u2019s sales fell 9%, while NVDA\u2019s rose 5.2%.',
  'At Micron, sales fell 9%, while NVDA\u2019s rose 5.2%.',
  'Among chipmakers Micron\u2019s sales fell 9% and NVDA\u2019s rose 5.2%.',
  'Sales fell 9% last year at Micron, but NVDA\u2019s rose 5.2%.',
  'Sales fell 9%, Micron said, while NVDA\u2019s rose 5.2%.',
  'On the scan Micron\u2019s score is 61, and NVDA\u2019s is 48.',
  'NVDA sales rose 5.2% and it is 30% of your fund, versus AMD\u2019s 20%.',
  'NVDA sales rose 5.2% and its weight in your fund is above AMD\u2019s 20%.',
  'NVDA sales rose 5.2%, and your position is larger than AMD\u2019s 20%.',
  'NVDA sales rose 5.2% and it is 30% of the total, versus AMD\u2019s 20%.',
  'NVDA\u2019s score of 48 is below 50, and AMD\u2019s of 73 is above it.',
])('leaves alone %s', (claim) => {
  expect(companyContradiction(claim, companies)).toBeUndefined();
});

it('judges one company by its short name on its own figures, not on another company Lyra read about', () => {
  const only = companyEvidence([
    { ...base, symbol: 'NVDA', companyName: 'NVIDIA Corporation', score: 48 },
    { ...base, symbol: 'MU', companyName: 'Micron Technology, Inc.', score: 61 },
  ], [{ symbol: 'NVDA', lines: [snapshot(5.2, 12)] }]);
  expect(companyContradiction('Micron sales fell 9%.', only)).toBeUndefined();
  expect(companyContradiction('Micron\u2019s score is 48.', only)).toBe(SCORE);
  expect(companyContradiction('Nvidia sales rose 9%.', only)).toBe(GROWTH);
});

// With one company's accounts read, a sentence that only mentions another is still about the first.
const one = companyEvidence([
  { ...base, symbol: 'NVDA', companyName: 'NVIDIA Corporation', score: 48 },
  { ...base, symbol: 'MU', companyName: 'Micron Technology, Inc.', score: 61 },
  { ...base, symbol: 'ARM', companyName: 'Arm Holdings', score: 66 },
  { ...base, symbol: 'WDAY', companyName: 'Workday', score: 44 },
], [{ symbol: 'NVDA', lines: [snapshot(5.2, 12)] }]);

it.each([
  'Sales rose 22%, led by its cloud arm.', 'Sales rose 22%, led by its Micron deal.', 'NVDA: over the year, sales rose 22%, helped by Micron.',
  'Sales rose 22% on the last workday of the year.',
])('still stops %s', (claim) => {
  expect(companyContradiction(claim, one)).toBe(GROWTH);
});

it.each(['The score is 48, led by its cloud arm.', 'The score is 48, and its cloud arm is growing.', 'Micron sales fell 9%.', 'Arm sales rose 22%.'])('still keeps %s', (claim) => {
  expect(companyContradiction(claim, one)).toBeUndefined();
});
