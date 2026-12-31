import { expect, it } from 'vitest';
import { savedSales, type SavedLot } from '@/lib/true-return/saved-sales';
import { soldFromLots, type SoldLot } from '@/lib/true-return/sold-lots';

it('keeps known and unknown purchase basis separate after a saved sale reload', () => {
  // This is a readback check. The broker parser supplies only fully costed pieces.
  const sale = {
    symbol: 'ZZA.AX', currency: 'AUD', soldOn: '2026-05-04',
    tradeNumber: 'commsec:123', fingerprint: 'a'.repeat(64),
  };
  const rows: SoldLot[] = [
    { ...sale, piece: 1, quantity: 4, boughtOn: '2025-02-03', cost: 400, proceeds: 996 },
    { ...sale, piece: 2, quantity: 6, boughtOn: null, cost: null, proceeds: 1494 },
  ];
  const saved: SavedLot[] = rows.map((row, index) => ({ ...row, id: `saved-${index}`, savedAt: '2026-12-25T03:14:00.654321+00:00' }));
  const reloaded = JSON.parse(JSON.stringify(saved)) as SavedLot[];
  expect(savedSales(reloaded)[0]?.missingPurchase).toBe('partial');
  const accounted = soldFromLots(reloaded, { 'ZZA.AX': { splits: [], closes: {} } }, '2026-12-25');
  expect(accounted.parcels.map(({ shares }) => shares)).toEqual([4]);
  expect(accounted.leftOut.map(({ shares, reason }) => [shares, reason])).toEqual([[6, 'record']]);
});
