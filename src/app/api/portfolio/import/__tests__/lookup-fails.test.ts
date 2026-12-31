/** One share's look-up failing part way through a file: the others are saved, and the reply says which one was not. */
import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ saved: [] as string[], readable: true }));
vi.mock('@/lib/supabase/ticker', () => ({
  ensureTickerExists: async (symbol: string) => {
    if (symbol === 'ZZB') throw new TypeError('fetch failed: secret-host:5432');
    return { ok: true, symbol };
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'reader' } } }) },
    from: () => ({ select: () => ({ eq: async () => {
      if (!db.readable) throw new TypeError('fetch failed: secret-host:5432');
      return { data: [], error: null };
    } }) }),
    rpc: async (_name: string, { p_holdings }: { p_holdings: { symbol: string }[] }) => {
      db.saved.push(...p_holdings.map(({ symbol }) => symbol));
      return { data: { added: [p_holdings[0].symbol], already_held: [], inserted: p_holdings.length }, error: null };
    },
  }),
}));
import { POST } from '../route';

const send = async () => (await POST(new Request('http://x/api/portfolio/import', {
  method: 'POST',
  body: JSON.stringify({ holdings: ['ZZA', 'ZZB', 'ZZC'].map((symbol) => ({ symbol, quantity: 2, averageBuyPrice: 10, brokerageFee: 0, purchaseDate: '2026-03-05' })) }),
}) as never)).json();

beforeEach(() => {
  Object.assign(db, { saved: [], readable: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

it('saves the names either side of it and names the one it left', async () => {
  const body = await send();
  expect(db.saved).toEqual(['ZZA', 'ZZC']);
  expect(body).toMatchObject({ ok: false, added: 2, failed: [{ symbol: 'ZZB', reason: 'Lyra could not look up this share, so it was left as it was.' }] });
  expect(JSON.stringify(body)).not.toContain('secret-host');
});

it('says nothing was changed when it stops before any save, in plain words', async () => {
  db.readable = false;
  expect(await send()).toEqual({ ok: false, error: 'Lyra could not save this file, so nothing was changed.' });
  expect(db.saved).toEqual([]);
});
