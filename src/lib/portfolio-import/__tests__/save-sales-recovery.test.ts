import { expect, it } from 'vitest';
import { saveSales } from '../save-sales';
import { soldLots, soldFromLots } from '@/lib/true-return/sold-lots';

it('recovers a basis-free fictional sale once, isolated by owner', async () => {
  type Row = Record<string, unknown> & { id: string; user_id: string };
  const rows: Row[] = [];
  let n = 0;
  const db = {
    from: () => {
      let user = '';
      return { select() { return this; }, eq(_k: string, v: string) { user = v; return this; },
        is() { return this; }, order() { return this; },
        async range(a: number, b: number) { return { data: rows.filter(r => r.user_id === user && !r.undone_at).slice(a,b+1), error: null }; } };
    },
    async rpc(_name: string, args: {p_undo: string[];p_rows: Row[]}) {
      for (const id of args.p_undo) { const row = rows.find(r => r.id === id); if (row) row.undone_at = 'synthetic'; }
      for (const row of args.p_rows) rows.push({ ...row, id: `fictional-${++n}` });
      return { data: args.p_rows.length, error: null };
    },
  };
  const sale = { symbol:'BHP.AX',currency:'AUD',soldOn:'2026-12-10',shares:2,price:45,fee:0,tradeNumber:null,pieces:[] };
  const bare = soldLots([], [sale]);
  const full = soldLots([{ ...sale, pieces:[{ shares:2,boughtOn:'2026-12-01',cost:80 }] }]);
  const live = (user: string) => rows.filter(r => r.user_id === user && !r.undone_at);
  expect((await saveSales(db as never,'a',bare))?.added).toBe(1);
  expect(live('a')).toMatchObject([{cost:null,bought_on:null}]);
  expect((await saveSales(db as never,'a',bare))?.added).toBe(0);
  expect((await saveSales(db as never,'b',bare))?.added).toBe(1);
  expect(await saveSales(db as never,'a',full)).toMatchObject({ added: 0, already: 1 });
  expect(live('a')).toMatchObject([{cost:80,bought_on:'2026-12-01'}]);
  expect(live('b')).toMatchObject([{cost:null,bought_on:null}]);
  expect((await saveSales(db as never,'a',full))?.added).toBe(0);
  expect(live('a')).toHaveLength(1);
  const parsed = live('a').map(r => ({symbol:String(r.symbol),currency:String(r.currency),quantity:Number(r.quantity),
    boughtOn:r.bought_on as string|null,cost:r.cost as number|null,soldOn:String(r.sold_on),proceeds:Number(r.proceeds),
    tradeNumber:r.trade_number as string|null,fingerprint:String(r.fingerprint),piece:Number(r.piece)}));
  const result = soldFromLots(parsed as never, {'BHP.AX':{splits:[],closes:{}}},'2026-12-23');
  expect(result.parcels).toMatchObject([{cost:80,worth:90}]);
  expect(result.leftOut).toEqual([]);
});
