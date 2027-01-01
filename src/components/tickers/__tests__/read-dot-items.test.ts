/** The dots come from the results Events lists, not only from the newest under What is new. A made-up company. */
import { expect, it, vi } from 'vitest';
import type { NewItem } from '../what-is-new';
import { everyResult } from '../results-item';
import { readDotItems } from '../read-dot-items';

const mocks = vi.hoisted(() => ({ rows: [] as unknown[], quarters: null as unknown }));
vi.mock('@/components/tickers/read-new', () => ({ readNewRows: async () => mocks.rows }));
vi.mock('@/lib/sec/read', () => ({ keptQuarters: async () => { if (mocks.quarters === 'down') throw new Error('down'); return mocks.quarters; } }));
vi.mock('@/lib/sec/filings-live', () => ({ keptFilingIndex: async () => null }));

const quarter = (periodEnd: string, value: number, filed: string, at: number) => ({
  periodStart: periodEnd, periodEnd, fiscalYear: 2026, fiscalQuarter: 1 as const, grossProfit: null, operatingProfit: null, netIncome: null,
  sales: { value, accession: `0000000001-26-00000${at}`, filed, form: '10-Q' },
});
const kept = { cik: 1, newestEnd: '2026-09-30', quarters: [
  quarter('2025-06-30', 200, '2025-08-12', 1), quarter('2025-09-30', 210, '2025-11-12', 2), quarter('2026-06-30', 240, '2026-08-12', 3), quarter('2026-09-30', 252, '2026-11-12', 4),
] };

it('adds each older quarter once, newest first, and leaves the rows as they are', async () => {
  const [newest] = everyResult(kept, []);
  const buy = { id: 'buy', kind: 'insider', day: '2026-12-01' } as NewItem;
  mocks.rows = [buy, newest];
  mocks.quarters = kept;
  expect((await readDotItems('NWR')).map(({ day }) => day)).toEqual(['2026-12-01', '2026-11-12', '2026-08-12']);
});

it('keeps the rows when the accounts did not come back', async () => {
  mocks.quarters = 'down';
  expect(await readDotItems('NWR')).toBe(mocks.rows);
});
