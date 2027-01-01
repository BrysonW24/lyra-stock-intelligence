import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  calls: [] as string[],
}));

vi.mock('@/lib/supabase/ticker', () => ({
  ensureTickerExists: async (symbol: string) => ({ ok: true, symbol }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'owner-a' } } }) },
    from: () => ({
      select: () => ({
        eq: async () => ({ data: state.rows.map((row) => ({ ...row })), error: null }),
      }),
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.calls.push(name);
      if (name === 'add_holdings_if_absent') {
        for (const row of args.p_holdings as Record<string, unknown>[]) {
          state.rows.push({ ...row, id: 'saved', is_active: true, currency: 'AUD' });
        }
      } else if (name === 'replace_imported_holding') {
        state.rows = (args.p_rows as Record<string, unknown>[]).map((row) => ({
          ...row, symbol: args.p_symbol, is_active: true, currency: 'AUD',
        }));
      }
      // The transaction committed, but the transport lost the reply.
      throw new TypeError('fetch failed');
    },
  }),
}));

import { POST } from '../route';

const holding = {
  symbol: 'CBA.AX',
  quantity: 5,
  averageBuyPrice: 120,
  brokerageFee: 5,
  purchaseDate: '2026-03-05',
};
const send = async (ifHeld: 'skip' | 'replace') => {
  const response = await POST(new Request('http://x/api/portfolio/import', {
    method: 'POST',
    body: JSON.stringify({ holdings: [holding], ifHeld }),
  }) as never);
  return { status: response.status, body: await response.json() };
};

beforeEach(() => {
  state.rows = [];
  state.calls = [];
});

describe('committed import with lost RPC acknowledgement', () => {
  it('labels an added holding unconfirmed and never automatically replays the write', async () => {
    const result = await send('skip');
    expect(result).toMatchObject({
      body: {
        ok: false,
        added: 0,
        checkHoldings: ['CBA.AX'],
        failed: [{
          symbol: 'CBA.AX',
          reason: 'Lyra could not confirm this holding was saved, so check your portfolio before you try again.',
        }],
      },
    });
    expect(state.rows).toHaveLength(1);
    expect(state.calls).toEqual(['add_holdings_if_absent']);
  });

  it('labels a replacement unconfirmed without repeating it', async () => {
    state.rows = [{
      id: 'prior', symbol: 'CBA.AX', quantity: 3, average_buy_price: 110,
      brokerage_fee: 5, purchase_date: '2026-02-05', is_active: true, currency: 'AUD',
    }];
    const result = await send('replace');
    expect(result.body).toMatchObject({
      ok: false, added: 0, checkHoldings: ['CBA.AX'],
      failed: [{ symbol: 'CBA.AX', reason: expect.stringContaining('could not confirm') }],
    });
    expect(state.rows).toHaveLength(1);
    expect(state.calls).toEqual(['replace_imported_holding']);
  });
});
