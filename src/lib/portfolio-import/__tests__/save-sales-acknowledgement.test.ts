import { expect, it } from 'vitest';
import { soldLots } from '@/lib/true-return/sold-lots';
import { saveSales, type Row } from '../save-sales';

const symbols = ['AAA.AX', 'BBB.AX'];
const sale = { currency: 'AUD', price: 45, fee: 0, tradeNumber: null, pieces: [] };
const lots = soldLots([], [
  { ...sale, symbol: 'AAA.AX', soldOn: '2026-12-09', shares: 2 },
  { ...sale, symbol: 'AAA.AX', soldOn: '2026-12-10', shares: 99 },
  { ...sale, symbol: 'BBB.AX', soldOn: '2026-12-10', shares: 1 },
]);

type Fault = 'read throws' | 'incomplete read' | 'refused' | 'reply throws' | 'uncoded error' | 'coded connection loss' | 'wrong count';

function book(fault: Fault) {
  const rows: Row[] = [];
  const writes: string[] = [];
  let reads = 0;
  const db = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        order() { return this; },
        async range(from: number, to: number) {
          reads++;
          if (reads === 1 && fault === 'read throws') throw new TypeError('connection lost');
          if (reads === 1 && fault === 'incomplete read') return { data: null, error: { message: 'read failed' } };
          return { data: rows.slice(from, to + 1), error: null };
        },
      };
    },
    async rpc(name: string, { p_rows }: { p_rows: Omit<Row, 'id'>[] }) {
      writes.push(name);
      if (writes.length === 1 && fault === 'refused') return { data: null, error: { code: '40001' } };
      // Append unconditionally so an accidental second write really would duplicate the sales.
      for (const row of p_rows) rows.push({ ...row, id: String(rows.length + 1) });
      if (writes.length === 1 && fault === 'reply throws') throw new TypeError('connection lost');
      if (writes.length === 1 && fault === 'uncoded error') return { data: null, error: { message: 'connection lost' } };
      if (writes.length === 1 && fault === 'coded connection loss') return { data: null, error: { code: 'ECONNRESET' } };
      if (writes.length === 1 && fault === 'wrong count') return { data: 0, error: null };
      return { data: p_rows.length, error: null };
    },
  };
  return { save: () => saveSales(db as unknown as Parameters<typeof saveSales>[0], 'reader', lots), rows, writes };
}

for (const fault of ['reply throws', 'uncoded error', 'coded connection loss', 'wrong count'] as const) {
  it(`reports each uncertain symbol once after commit and re-reads without duplicating sales when ${fault}`, async () => {
    const { save, rows, writes } = book(fault);
    const result = await save();
    expect(rows.map(row => row.cost)).toEqual([null, null, null]);
    const committed = rows.map(row => row.id);
    expect(await save()).toEqual({ added: 0, already: 3, noPurchase: symbols });
    expect(writes).toEqual(['save_imported_sales']);
    expect(rows.map(row => row.id)).toEqual(committed);
    expect(result).toEqual({ added: 0, already: 0, uncertain: symbols });
  });
}

for (const fault of ['read throws', 'incomplete read', 'refused'] as const) {
  it(`reports no committed sales and permits a clean retry when ${fault}`, async () => {
    const { save, rows, writes } = book(fault);
    expect(await save()).toBeNull();
    expect(writes).toEqual(fault === 'refused' ? ['save_imported_sales'] : []);
    expect(rows).toHaveLength(0);
    expect(await save()).toEqual({ added: 3, already: 0, noPurchase: symbols });
    expect(rows).toHaveLength(3);
    expect(await save()).toEqual({ added: 0, already: 3, noPurchase: symbols });
    expect(rows).toHaveLength(3);
    expect(writes).toHaveLength(fault === 'refused' ? 2 : 1);
  });
}
