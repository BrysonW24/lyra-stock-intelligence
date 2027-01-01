/** The stored read behind "price against other scanned names": each name's newest row, with the day it was stored and its source. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PriceRow } from '@/lib/price-context';
import { SCANNED_NAMES } from '@/lib/sec/names';

const db = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  selected: '',
  cached: null as PriceRow[] | null,
  store: null as Map<string, PriceRow[]> | null,
  reads: 0,
}));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => db.store?.get(key) ?? db.cached,
  cacheSet: async (key: string, rows: PriceRow[]) => { db.store?.set(key, rows); },
}));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    from: () => ({
      select: (columns: string) => {
        db.reads++;
        db.selected = columns;
        return { gte: () => ({ order: () => ({ limit: async () => ({ data: db.rows, error: null }) }) }) };
      },
    }),
  }),
}));

import { getPriceContext, newestMultiples } from '@/lib/price-context-live';

const names = SCANNED_NAMES.map(([symbol]) => symbol);
const [own, ...rest] = names;

beforeEach(() => {
  db.cached = null;
  db.store = null;
  db.reads = 0;
  // Newest first, as the read orders them: the name asked about has an older row too.
  db.rows = [
    { symbol: own, pe: 60, price_to_sales: 20, snapshot_date: '2026-12-19', source_name: ' Finnhub company profile and metrics ' },
    { symbol: own, pe: 55, price_to_sales: 18, snapshot_date: '2026-12-18', source_name: 'An older source' },
    ...rest.map((symbol, index) => ({ symbol, pe: 10 + index, price_to_sales: 1 + index, snapshot_date: '2026-12-17', source_name: 'Finnhub company profile and metrics' })),
  ];
});

describe('the stored price figures', () => {
  it("gives the comparison the name's newest figure, the day it was stored and its source", async () => {
    const context = await getPriceContext(own!, new Date('2026-12-21T01:00:00Z'));
    expect(context).toMatchObject({ measure: 'profit', value: 60, asOf: '2026-12-19', source: 'Finnhub company profile and metrics' });
    expect(db.selected.split(',')).toEqual(expect.arrayContaining(['snapshot_date', 'source_name']));
  });

  it('keeps a row whose date or source is missing, without inventing either', () => {
    const [row] = newestMultiples([{ symbol: own, pe: 60, price_to_sales: 20, snapshot_date: null, source_name: '  ' }]);
    expect(row).toEqual({ symbol: own, pe: 60, priceToSales: 20 });
    expect(newestMultiples([{ symbol: own, pe: 60, price_to_sales: 20, snapshot_date: '2026-12-19T00:00:00Z', source_name: 7 }])[0]).toEqual({ symbol: own, pe: 60, priceToSales: 20, asOf: '2026-12-19' });
    expect(newestMultiples([{ symbol: 'NOT-SCANNED', pe: 1, price_to_sales: 1, snapshot_date: '2026-12-19' }])).toEqual([]);
  });
});

describe('eligible snapshots for price comparison', () => {
  const at = new Date('2026-03-03T01:00:00Z');
  const day = '2026-03-02';
  const peers = rest.slice(0, 20).map(symbol => ({ symbol, pe: 20, snapshot_date: day }));

  it('rejects rolled calendar dates and accepts the real last day of February', async () => {
    for (const date of ['2026-02-30', '2026-02-29T00:00:00Z', '2026-03-04', '2026-02-28bad']) {
      db.rows = [...peers, { symbol: own, pe: 15, snapshot_date: date }];
      expect(await getPriceContext(own!, at)).toBeNull();
    }
    db.rows = [...peers, { symbol: own, pe: 15, snapshot_date: '2026-02-28' }];
    expect(await getPriceContext(own!, at)).toMatchObject({ value: 15, others: 20 });
  });

  it('withholds a conflicting newest day in either order without falling back to an older figure', async () => {
    const first = { symbol: own, pe: 15, snapshot_date: day };
    const second = { ...first, pe: 45 };
    for (const pair of [[first, second], [second, first]]) {
      db.rows = [...pair, ...peers, { ...first, snapshot_date: '2026-03-01' }];
      expect(await getPriceContext(own!, at)).toBeNull();
    }
    db.rows = [first, { ...first, pe: '15' }, ...peers];
    expect(await getPriceContext(own!, at)).toMatchObject({ value: 15, others: 20 });
  });

  it('refreshes a warm comparison at UTC midnight and reuses the new rows later that day', async () => {
    // All three reads fall on 23 Dec in Sydney. The as-of dates come from the stored rows.
    db.store = new Map();
    const batch = (snapshot_date: string, pe: number) => [
      { symbol: own, pe, snapshot_date },
      ...rest.slice(0, 20).map(symbol => ({ symbol, pe: 20, snapshot_date })),
    ];
    const previous = batch('2026-12-21T22:30:00Z', 10);
    db.rows = previous;
    const before = await getPriceContext(own!, new Date('2026-12-22T21:59:00Z'));
    expect(before).toMatchObject({
      value: 10, place: 'cheaper', asOf: '2026-12-21', others: 20,
      othersAsOf: { from: '2026-12-21', to: '2026-12-21' },
    });
    expect(db.reads).toBe(1);

    db.rows = [...batch('2026-12-22T22:30:00Z', 40), ...previous];
    const after = await getPriceContext(own!, new Date('2026-12-23T00:01:00Z'));
    expect(after).toMatchObject({
      value: 40, place: 'dearer', asOf: '2026-12-22', others: 20,
      othersAsOf: { from: '2026-12-22', to: '2026-12-22' },
    });
    expect(db.reads).toBe(2);

    db.rows = [];
    expect(await getPriceContext(own!, new Date('2026-12-23T00:02:00Z'))).toEqual(after);
    expect(db.reads).toBe(2);
    expect([...db.store.keys()].map(key => key.slice(-10))).toEqual(['2026-12-22', '2026-12-23']);
  });

  it('rechecks the day and distinct peer count on cache hits', async () => {
    const cached = names.slice(0, 21).map(symbol => ({ symbol, pe: 20, priceToSales: 4, asOf: day }));
    db.cached = [...cached, { ...cached[1]! }];
    expect((await getPriceContext(own!, at))?.others).toBe(20);
    for (const asOf of ['2026-02-30', '2026-02-23', '2026-03-04', undefined]) {
      db.cached = [{ ...cached[0]!, asOf }, ...cached.slice(1)];
      expect(await getPriceContext(own!, at)).toBeNull();
    }
    db.cached = [...cached, { ...cached[1]!, pe: 45 }];
    expect(await getPriceContext(own!, at)).toBeNull();
  });
});
