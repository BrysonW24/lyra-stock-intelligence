import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { fundamentalsLines } from '@/components/tickers/TickerFundamentals';
import { mapFundamentalsRow } from '@/lib/fundamentals-live';
import { MIN_OTHERS, priceContext, priceLines, type PriceRow } from '@/lib/price-context';
import { getPriceContext } from '@/lib/price-context-live';

const cache = vi.hoisted(() => ({ rows: [] as PriceRow[] }));
vi.mock('@/lib/cache', () => ({ cacheGet: async () => cache.rows, cacheSet: async () => {} }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));

const own = { symbol: 'S0', pe: -1, priceToSales: 3, asOf: '2026-12-21' };
const peers = Array.from({ length: MIN_OTHERS }, (_, i) => ({ ...own, symbol: 'S' + (i + 1), priceToSales: i + 1 }));
function panel(price_to_sales: number | string | null) {
  const f = mapFundamentalsRow({ symbol: own.symbol, snapshot_date: own.asOf, pe: own.pe, price_to_sales });
  assert.ok(f);
  const lines = fundamentalsLines(f);
  assert.equal(lines.find(line => line.label === 'P/E')?.value, 'Not meaningful (loss)');
  return lines.find(line => line.label === 'Price / sales')?.value;
}

for (const value of [0, '-0.001', -2]) {
  it('withholds a numeric P/S for ' + value + ' in figures and comparison', () => {
    const label = panel(value);
    assert.ok(label === undefined || label === 'Not meaningful', String(label));
    assert.equal(priceContext(own.symbol, [{ ...own, priceToSales: Number(value) }, ...peers]), null);
  });
}

it('omits missing or nonfinite P/S without dropping the P/E line', () => {
  for (const value of [null, '', 'abc', NaN, Infinity]) assert.equal(panel(value), undefined);
});

it('keeps a normal sales multiple and the one-decimal rounding boundary', () => {
  assert.equal(panel('28.4'), '28.4x');
  assert.equal(panel('0.05'), '0.1x');
  const ctx = priceContext(own.symbol, [{ ...own, priceToSales: 28.4 }, ...peers]);
  assert.ok(ctx);
  assert.equal(ctx.measure, 'sales');
  assert.match(priceLines(ctx)[0], /28\.4 times a year of its sales/);
});

function assertSmall(label: string, value: number) {
  const match = label.trim().match(/^(?:(<|under|less than|below)\s*)?(\d+(?:\.\d+)?(?:e-\d+)?)x?\.?$/i);
  assert.ok(match, label);
  const printed = Number(match[2]);
  assert.ok(printed > 0 && printed <= 0.1, label);
  if (match[1]) assert.ok(printed > value, label);
}

for (const small of [0.0499, 1e-7]) {
  it('distinguishes positive P/S ' + small + ' from zero in company figures', () => {
    const label = panel(String(small));
    assert.ok(label);
    assertSmall(label, small);
  });

  it('keeps the positive multiple and peer middle in the comparison text for ' + small, () => {
    const rows = [own, ...peers].map(r => ({ ...r, priceToSales: small }));
    const ctx = priceContext(own.symbol, rows);
    assert.ok(ctx);
    assert.equal(ctx.measure, 'sales');
    assert.equal(ctx.value, small);
    assert.equal(ctx.middle, small);
    const [headline, middle] = priceLines(ctx);
    assertSmall(headline.split('price is ').at(-1)!.split(' times')[0], small);
    assertSmall(middle.split(' is ').at(-1)!, small);
  });
}

for (const [position, role] of [[0, 'company'], [1, 'peer']] as const) {
  it('rechecks a cached ' + role + ' at the seven-day UTC boundary', async () => {
    cache.rows = [own, ...peers].map((r, i) => i === position ? { ...r, asOf: '2026-12-14' } : r);
    const before = await getPriceContext(own.symbol, new Date('2026-12-21T23:59:00Z'));
    assert.equal(before?.others, MIN_OTHERS);
    assert.equal(await getPriceContext(own.symbol, new Date('2026-12-22T00:01:00Z')), null);
  });
}
