/** A contract whose id changed leaves its earlier row stored. A reader sees it once, with the newest amount. */
import { expect, it } from 'vitest';
import { withoutCopies, type SourcedReason } from '../sourced-reasons';

const link = (id: string) => `https://www.usaspending.gov/award/${id}`;
const award = (patch: Partial<Extract<SourcedReason, { kind: 'gov_award' }>> = {}): SourcedReason => ({
  kind: 'gov_award', symbol: 'NVDA', agency: 'Department of Energy', date: '2026-10-05', dateIs: 'started',
  amountUsd: 5_000_000, sourceUrl: link('A'), readAt: '2026-12-20T00:00:00Z', ...patch,
});
const newer = { readAt: '2026-12-23T00:00:00Z' };
const amounts = (reasons: SourcedReason[]) => withoutCopies(reasons).map((r) => (r.kind === 'gov_award' ? r.amountUsd : 'other'));

it('keeps the newest read of one contract, whichever row comes first', () => {
  expect(amounts([award(), award({ ...newer, amountUsd: 3_000_000 })])).toEqual([3_000_000]);
  expect(amounts([award({ ...newer, amountUsd: 3_000_000 }), award()])).toEqual([3_000_000]);
});

it('lets a newer read withdraw an amount', () => {
  expect(amounts([award(), award({ ...newer, amountUsd: undefined })])).toEqual([undefined]);
});

it('says no amount when two rows read together disagree, and keeps it when they agree', () => {
  expect(amounts([award(), award({ amountUsd: 3_000_000 })])).toEqual([undefined]);
  expect(amounts([award(), award({ amountUsd: 3_000_000 }), award()])).toEqual([undefined]);
  expect(amounts([award(), award()])).toEqual([5_000_000]);
});

it('keeps separate contracts, companies and front-page links apart', () => {
  const front = { sourceUrl: 'https://www.usaspending.gov/' };
  expect(withoutCopies([award(), award({ sourceUrl: link('B') }), award({ symbol: 'AMD' }), award(front), award(front)])).toHaveLength(5);
});
