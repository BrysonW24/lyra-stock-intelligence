import { expect, it } from 'vitest';
import { companyContradiction, companyEvidence } from '@/lib/ai/guardrails/company-claims';
import { CHAT_ANSWER, type ChatInput } from '@/lib/ai/prompts/chat';
import { demoDashboardData } from '@/lib/demo-data';

const base = { ...demoDashboardData.signals[0]!, sample: false, priceDay: '2026-12-11', priceFinal: true };
const input: ChatInput = {
  conversation: [{ role: 'user', content: 'What did the 4 comparable names do? Compare QZX and QZY at the close.' }],
  actionsEnabled: false, tone: '', limits: '', card: '', deviceBook: '', history: '', docs: '',
  companies: companyEvidence([
    { ...base, symbol: 'QZX', companyName: 'Quartz Bay', score: 73, close: 34.25, priceChange1d: 2.7 },
    { ...base, symbol: 'QZY', companyName: 'Quartz Ridge', score: 48, close: 87.50, priceChange1d: -1.8 },
  ], []),
  dashboard: [
    '- The session: Prices for 6 of the 9 names Lyra lists. 2 closed higher, 1 lower, 1 flat.',
    'NAMES ASKED ABOUT, OR WHOSE PAGE IS OPEN:',
    '- QZX: score 73. QZX is Quartz Bay. Lyra scan close on 2026-12-11: USD 34.25 per share. Price +2.7% on Fri 11 Dec.',
    '- QZY: score 48. QZY is Quartz Ridge. Lyra scan close on 2026-12-11: USD 87.50 per share. Price -1.8% on Fri 11 Dec.',
  ].join('\n'),
};
const rendered = CHAT_ANSWER.render(input);
const check = (claim: string) => CHAT_ANSWER.check(claim, input, rendered);

it.each([
  '2 of 4 comparable names rose.', 'QZX closed at USD 34.25.', 'QZX rose 2.7%.', 'QZY fell 1.8%.',
])('keeps the grounded claim %s', (claim) => {
  expect(check(claim).value?.text).toBe(claim);
});

it.each([
  '1 of 4 comparable names rose.',
  'Of the four comparable names, all rose.',
  'All 6 names had a comparable move.',
  'Lyra read prices for all 9 listed names.',
  'QZX closed at USD 87.50.',
  'QZX fell 1.8%.',
  'QZX fell 2.7%.',
])('withholds or corrects a claim that misuses a grounded figure: %s', (claim) => {
  expect(check(claim).value?.text ?? '').not.toContain(claim);
});

// The guard alone, against a stored close with more places than an answer gives. Friday 11 December is the price's own day.
const stored = companyEvidence([
  { ...base, symbol: 'QZX', companyName: 'Quartz Bay', close: 187.5399932861328, priceChange1d: 1.2345 },
  { ...base, symbol: 'QZY', companyName: 'Quartz Ridge', close: 87.5, priceChange1d: -1.8 },
], []);

it.each([
  'QZX closed at US$187.54.', 'QZX closed at US$187.539993.', 'QZX closed at US$188.', 'QZX closed at US$187.54 on Fri 11 Dec.',
  'QZX rose 1.2%.', 'QZX rose 1.23% on Friday.', 'On 11 December 2026, QZX rose 1.2%.',
  'QZX closed at US$180.10 on Monday.', 'QZX closed at US$180.10 on Friday 4 Dec.', 'QZX rose 3% on Monday.',
  'QZX fell 8% in five days.', 'QZX fell 8% over the last 5 sessions.', 'QZX rose 4% in December.', 'QZX rose 40% in 2025.',
  'QZX fell 12% from its high.', 'QZX rose 20% above its low.', 'If QZX fell 10%, your holding would be worth less.',
  'The Nasdaq fell 0.8%, and QZX rose 1.2%.', 'QZX closed at US$187.54 while the S&P 500 fell 0.8%.', 'Micron fell 3%, while QZX rose 1.2%.',
  'QZX closed at US$187.54 and the Nasdaq fell 0.8%.', 'QZX rose 1.2% and closed at US$187.54.', 'Rivals of QZX fell 3%.',
  'QZX rose 12% in three months.', 'QZX rose 40% YTD.', 'QZX rose 9% in two weeks.', 'QZX rose 60% in three years.', 'QZX rose 2% more than the Nasdaq.',
])('does not hold back %s', (claim) => {
  expect(companyContradiction(claim, stored)).toBeUndefined();
});

it.each([
  ['QZX closed at US$87.50.', 'close belongs to another company'],
  ['QZX closed at US$187.', 'close belongs to another company'],
  ['QZX closed at US$187.45 on Fri 11 Dec.', 'close belongs to another company'],
  ['Quartz Bay closed at US$87.50, above its average.', 'close belongs to another company'],
  ['QZX fell 1.2%.', 'move contradicts this company’s daily change'],
  ['QZX rose 1.8% on Friday 11 December.', 'move contradicts this company’s daily change'],
  ['QZX rose 1.8% on 2026-12-11.', 'move contradicts this company’s daily change'],
  ['Quartz Ridge rose 1.8%.', 'move contradicts this company’s daily change'],
  ['The Nasdaq fell 0.8%, and QZX rose 1.8%.', 'move contradicts this company’s daily change'],
  ['The Nasdaq fell 0.8% and QZX rose 1.8%.', 'move contradicts this company’s daily change'],
  ['Micron fell 3%, while Quartz Bay (QZX) fell 1.2%.', 'move contradicts this company’s daily change'],
  ['QZX closed at US$187.54 and rose 1.8%.', 'move contradicts this company’s daily change'],
  ['QZX closed at US$187.54 on Fri 11 Dec, and rose 1.8%.', 'move contradicts this company’s daily change'],
  ['QZX rose 1.2% and closed at US$87.50.', 'close belongs to another company'],
  ['On Friday QZX shares closed at US$87.50 while the S&P 500 fell 0.8%.', 'close belongs to another company'],
])('holds back %s', (claim, reason) => {
  expect(companyContradiction(claim, stored)).toBe(reason);
});

// Short names, two companies in one sentence, and trading outside the session.
const short = companyEvidence([
  { ...base, symbol: 'MU', companyName: 'Micron Technology, Inc.', close: 251.37, priceChange1d: 3.04 },
  { ...base, symbol: 'NVDA', companyName: 'NVIDIA Corporation', close: 187.54, priceChange1d: 1.2345 },
  { ...base, symbol: 'TSM', companyName: 'Taiwan Semiconductor Manufacturing', close: 301.1, priceChange1d: 0.52 },
  { ...base, symbol: 'DOW', companyName: 'Dow Inc.', close: 24.2, priceChange1d: -2.1 },
  { ...base, symbol: 'QZX', companyName: 'Quartz Bay', close: 34.25, priceChange1d: 2.7 },
  { ...base, symbol: 'QZY', companyName: 'Quartz Ridge', close: 87.5, priceChange1d: -1.8 },
], []);

it.each([
  'Micron (MU) closed at US$251.37.', 'Micron rose 3%.', 'Nvidia rose 1.2%, while Micron rose 3%.', 'TSMC rose 0.5%.',
  'Dow fell 0.4%.', 'Quartz rose 9%.', 'Micron, TSMC, and Nvidia rose 3%, 0.5% and 1.2%.',
  'Nvidia rose 2% in premarket trading.', 'NVDA rose 2% pre-market.', 'NVDA fell 1% in extended trading.',
])('leaves alone %s', (claim) => {
  expect(companyContradiction(claim, short)).toBeUndefined();
});

it.each([
  ['Micron (MU) closed at US$187.54.', 'close belongs to another company'],
  ['Micron closed at US$187.54, and Nvidia closed at US$187.54.', 'close belongs to another company'],
  ['Micron\u2019s shares closed at US$187.54.', 'close belongs to another company'],
  ['Micron rose 3%, while Nvidia fell 1.2%.', 'move contradicts this company\u2019s daily change'],
  ['Micron rose 1.2%.', 'move contradicts this company\u2019s daily change'],
  ['TSMC (TSM) fell 0.5%.', 'move contradicts this company\u2019s daily change'],
  ['Overall, Nvidia rose 3%.', 'move contradicts this company\u2019s daily change'],
])('stops %s', (claim, reason) => {
  expect(companyContradiction(claim, short)).toBe(reason);
});

// A sector or a country is not the company whose name starts with that word.
const sectors = companyEvidence([
  { ...base, symbol: 'UUUU', companyName: 'Energy Fuels', close: 18.4, priceChange1d: -3.1 },
  { ...base, symbol: 'QUBT', companyName: 'Quantum Computing Inc', close: 12.6, priceChange1d: -4.2 },
  { ...base, symbol: 'USAR', companyName: 'USA Rare Earth', close: 21.7, priceChange1d: -1.6 },
], []);

it.each([
  'Tech fell 1%, while energy rose 2%.', 'Energy rose 2%.', 'Quantum rose 5%.', 'Tech fell 1%, while quantum computing rose 5%.',
  'The market was mixed: the UK fell 1%, while USA rose 0.5%.', 'Energy Fuels fell 3.1%.', 'QUBT fell 4.2%.',
])('leaves alone %s', (claim) => {
  expect(companyContradiction(claim, sectors)).toBeUndefined();
});

it.each([
  ['Energy Fuels rose 2%.', 'move contradicts this company\u2019s daily change'],
  ['Quantum Computing Inc rose 5%.', 'move contradicts this company\u2019s daily change'],
  ['USA Rare Earth rose 0.5%.', 'move contradicts this company\u2019s daily change'],
  ['UUUU closed at US$12.60.', 'close belongs to another company'],
])('stops %s', (claim, reason) => {
  expect(companyContradiction(claim, sectors)).toBe(reason);
});
