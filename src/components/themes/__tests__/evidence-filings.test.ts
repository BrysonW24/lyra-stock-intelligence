/** What a theme page asks of the kept filings: an answer at once, and a read of what is due only after the page has gone. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { later, kept, reading } = vi.hoisted(() => ({ later: [] as (() => unknown)[], kept: vi.fn(), reading: vi.fn(async () => undefined) }));
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: (work: () => unknown) => void later.push(work) }));
vi.mock('@/lib/local-day-server', () => ({ savedZone: async () => 'Australia/Sydney' }));
vi.mock('@/lib/sec/theme-filings-live', () => ({ keptThemeFilings: kept, readThemeFilings: reading }));

import { readFilingQuestions } from '@/components/themes/evidence-filings';
import { getThemeCompanies } from '@/lib/world-radar';

const companies = getThemeCompanies().slice(0, 2);

beforeEach(() => {
  later.length = 0;
  vi.clearAllMocks();
  vi.useFakeTimers({ now: Date.parse('2026-12-31T00:00:00Z') });
});
afterEach(() => vi.useRealTimers());

it('reads nothing from SEC when no list is due', async () => {
  kept.mockResolvedValue({ kept: { read: 2, readAt: '2026-12-30T14:00:00Z', filings: [] }, due: false });
  // 2pm on the 30th in London is the 31st in Sydney.
  expect(await readFilingQuestions(companies)).toEqual({ bySymbol: {}, read: 2, readOn: '2026-12-31' });
  expect(later).toHaveLength(0);
});

it('answers first and reads every theme’s companies afterwards when some are due', async () => {
  kept.mockResolvedValue({ kept: null, due: true });
  expect(await readFilingQuestions(companies)).toBeNull();
  expect(reading).not.toHaveBeenCalled();
  expect(later).toHaveLength(1);
  await later[0]!();
  expect(reading).toHaveBeenCalledWith(getThemeCompanies().map(({ symbol }) => symbol));
});

it('gives up on a store that hangs, and says the filings were not read', async () => {
  kept.mockReturnValue(new Promise(() => {}));
  const asked = readFilingQuestions(companies);
  await vi.advanceTimersByTimeAsync(1_600);
  expect(await asked).toBeNull();
});
