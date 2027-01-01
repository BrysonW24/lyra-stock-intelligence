import { describe, expect, it } from 'vitest';
import { parseBrokerFiles, splitCsv } from '@/lib/portfolio-import/parse';
import { lotToday, type SplitHistory } from '@/lib/portfolio-import/splits';

// Fictional S04 trade dates and prices; production parser and split processor.
const csv = [
  'Trade Date,Symbol,Side,Units,Avg. Price,Currency',
  '2026-12-01,BHP.AX,Buy,5,40,AUD',
  '2026-12-09,BHP.AX,Sell,2,45,AUD',
].join('\n');
const read = (splits: SplitHistory) => {
  const result = parseBrokerFiles([{ name: 'S04-fictional.csv', sources: [{ lines: splitCsv(csv) }] }], { splits });
  if (!result.ok) throw new Error(result.error);
  return result;
};
const known: SplitHistory = { 'BHP.AX': { splits: [{ date: '2026-12-05', factor: 2, label: '2-for-1' }], closes: { '2026-12-01': 20 } } };

describe('S04 split controls through the actual broker parser', () => {
  it('keeps an explicitly split-free file at three original shares', () => {
    const result = read({ 'BHP.AX': { splits: [], closes: {} } });
    expect(result.issues).toEqual([]);
    expect(result.rows).toMatchObject([{ symbol: 'BHP.AX', quantity: 3, averageBuyPrice: 40 }]);
  });

  it('uses the dated 2-for-1 action for a sale already in new shares', () => {
    const result = read(known);
    expect(result.issues).toEqual([]);
    expect(result.rows).toMatchObject([{ symbol: 'BHP.AX', quantity: 4, averageBuyPrice: 40 }]);
    const today = lotToday(result.rows[0]!, known);
    expect(today).toMatchObject({ quantity: 8, averageBuyPrice: 20 });
    expect(today.quantity * today.averageBuyPrice).toBe(160);
  });

  it('does not turn an unavailable action read into proof of no split', () => {
    const result = read({ 'BHP.AX': null });
    expect(result.notes.join(' ')).toMatch(/splits could not be checked for BHP\.AX/i);
    // The parser's raw residual is not a certified present-day quantity.
    expect(result.notes.join(' ')).not.toMatch(/no split/i);
  });
});
