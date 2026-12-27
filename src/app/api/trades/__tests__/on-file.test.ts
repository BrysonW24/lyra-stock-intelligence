/** Logging a trade adds a company Lyra has no row for. One already on file is left as it is. */
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Row = Record<string, unknown>;
const table = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock('@/lib/supabase/server', () => ({
  // The look before the save finds no row, as when two people add one company at the same moment.
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: (name: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: name === 'stock_tickers' ? null : { base_currency: 'USD' } }) }) }) }),
    rpc: async () => ({ data: null, error: { code: 'P0001', message: 'Not enough available cash.' } }),
  }),
  createSupabaseServiceClient: () => ({
    from: () => ({
      upsert: async (row: Row, { ignoreDuplicates = false }: { ignoreDuplicates?: boolean } = {}) => {
        const at = table.rows.findIndex(({ symbol }) => symbol === row.symbol);
        if (at < 0) table.rows.push(row);
        else if (!ignoreDuplicates) table.rows[at] = { ...table.rows[at], ...row };
        return { error: null };
      },
    }),
  }),
}));
vi.mock('@/lib/market/quote', () => {
  const quote = async () => ({ valid: true, symbol: 'NVDA', name: 'NVIDIA', exchange: 'NASDAQ', price: 200, currency: 'USD' });
  return { lookupMarketQuote: quote, lookupMarketQuoteUncached: quote };
});
vi.mock('@/lib/messaging/next-step', () => ({ countTradeAfterMessage: async () => {} }));

import { POST } from '../route';

const log = () => POST(new NextRequest('http://lyra.test/api/trades', { method: 'POST', body: JSON.stringify({ side: 'buy', symbol: 'NVDA', shares: 5, price: 100, tradedOn: '2026-12-21' }) }));

it('never switches a company on file back on, or takes it out of the scan', async () => {
  const onFile = { symbol: 'NVDA', company_name: 'NVIDIA Corporation', category: 'semis', is_active: false, scan_enabled: false };
  table.rows = [{ ...onFile }];
  await log();
  expect(table.rows).toEqual([onFile]);
});

it('adds one that is not on file, outside the scan', async () => {
  table.rows = [];
  await log();
  expect(table.rows).toEqual([expect.objectContaining({ symbol: 'NVDA', category: 'user_logged', is_active: true, scan_enabled: false })]);
});
