/** The history of a holding, worked out from the kept record. The figures are the drawing's own (holding-history-v3.html). */
import { describe, expect, it } from 'vitest';
import { byMonth, changeOf, entryWords, fieldsOf, kindWord, lineWords, savedWhen, sinceWords, symbolHistory, type HoldingChange } from '@/lib/holding-history';

const lot = (symbol: string, quantity: number | null, price: number | null, over: Record<string, unknown> = {}) => ({
  symbol, quantity, average_buy_price: price, brokerage_fee: 5, purchase_date: '2027-03-02', currency: 'USD', is_active: true, ...over,
});
const row = (id: number, position: string, what: string, before: unknown, after: unknown, at: string) =>
  changeOf({ id, position_id: position, what, before, after, changed_at: at })!;

const FIRST = row(1, 'a', 'added', null, lot('NVDA', 10, 130), '2027-01-11T22:00:00Z');
const SECOND = row(2, 'b', 'added', null, lot('NVDA', 12, 128), '2027-03-03T01:00:00Z');
const LESS = row(3, 'b', 'changed', lot('NVDA', 12, 128), lot('NVDA', 10, 128), '2027-03-16T22:14:00Z');
const LESS_AGAIN = row(4, 'b', 'changed', lot('NVDA', 10, 128), lot('NVDA', 6, 128), '2027-05-20T01:00:00Z');
const FOUR = [FIRST, SECOND, LESS, LESS_AGAIN];
const HELD = [{ lot: 'a', symbol: 'NVDA', shares: 10 }, { lot: 'b', symbol: 'NVDA', shares: 6 }];
const TODAY = '2027-06-01';

describe('a holding added since the record began', () => {
  const kept = symbolHistory({ changes: FOUR, held: HELD }, 'nvda', TODAY);

  it('joins its purchases, newest first, and adds them up after each save', () => {
    expect(kept.entries.map(entryWords)).toEqual(['10 to 6 shares', '12 to 10 shares', '12 shares at US$128.00', '10 shares at US$130.00']);
    expect(kept.now).toBe(16);
    expect(kept.older).toBe(false);
    expect(sinceWords(kept)).toBe('4 entries since 12 Jan 2027');
    expect(lineWords(kept.line!)).toBe('Shares saved: 10 on 12 Jan 2027, 22 on 3 Mar 2027, 20 on 17 Mar 2027, 16 on 20 May 2027');
    expect(kept.line!.steps.map(({ mark }) => mark)).toEqual(['added', 'added', 'changed', 'changed']);
  });

  it('dates a save by the day it was in Sydney, not the day it was in London', () => {
    expect(savedWhen(LESS)).toBe('17 Mar 2027, 9:14am Sydney');
  });

  it('leaves another company out of it', () => {
    const other = row(5, 'c', 'added', null, lot('MSFT', 3, 400), '2027-05-21T01:00:00Z');
    expect(symbolHistory({ changes: [...FOUR, other], held: HELD }, 'NVDA', TODAY).entries).toHaveLength(4);
  });
});

describe('a holding saved before the record began', () => {
  it('says when its history starts, from the purchase held, with no change kept', () => {
    const kept = symbolHistory({ changes: [], held: [{ lot: 'a', symbol: 'NVDA', shares: 16 }] }, 'NVDA', TODAY);
    expect(kept).toMatchObject({ entries: [], now: 16, older: true, since: '2027-01-01', line: null });
    expect(sinceWords(kept)).toBe('No change since 1 Jan 2027');
  });

  it('starts the line at what it was, on the day the record began and never before it', () => {
    const kept = symbolHistory({ changes: [LESS, LESS_AGAIN], held: HELD }, 'NVDA', TODAY);
    expect(kept.older).toBe(true);
    // The first purchase was never changed, so its 10 shares are counted from the start.
    expect(kept.line).toMatchObject({ from: '2027-01-01', start: 22, steps: [{ day: '2027-03-17', total: 20 }, { day: '2027-05-20', total: 16 }] });
  });
});

describe('when there is no line to draw', () => {
  it('leaves it out under two entries, and when every save was on one day', () => {
    expect(symbolHistory({ changes: [FIRST], held: [] }, 'NVDA', TODAY).line).toBeNull();
    const sameDay = row(2, 'b', 'added', null, lot('NVDA', 12, 128), '2027-01-11T23:00:00Z');
    expect(symbolHistory({ changes: [FIRST, sameDay], held: [] }, 'NVDA', TODAY).line).toBeNull();
  });

  it('leaves it out, and the total, when a purchase has no share count', () => {
    const unknown = row(2, 'b', 'added', null, lot('NVDA', null, 128), '2027-03-03T01:00:00Z');
    expect(symbolHistory({ changes: [FIRST, unknown], held: [] }, 'NVDA', TODAY)).toMatchObject({ now: null, line: null });
    expect(entryWords(unknown)).toBe('No share count saved');
  });
});

describe('closed, opened again and removed', () => {
  const was = lot('CBA.AX', 20, 158, { currency: 'AUD' });
  const closed = row(1, 'c', 'closed', was, { ...was, is_active: false }, '2027-05-05T01:00:00Z');
  const again = row(2, 'c', 'reopened', { ...was, is_active: false }, was, '2027-05-05T02:00:00Z');
  const removed = row(3, 'c', 'removed', was, null, '2027-05-06T01:00:00Z');

  it('counts no shares once it is closed or removed, and counts them again once it is open', () => {
    const now = (...changes: HoldingChange[]) => symbolHistory({ changes, held: [] }, 'CBA.AX', TODAY).now;
    expect([now(closed), now(closed, again), now(closed, again, removed)]).toEqual([0, 20, 0]);
  });

  it('says what it was in plain words, and never that it was sold', () => {
    expect([closed, again, removed].map((change) => `${entryWords(change)}, ${kindWord(change)}`)).toEqual([
      '20 shares at A$158.00, Closed', '20 shares at A$158.00, Opened again', '20 shares at A$158.00, Removed',
    ]);
  });
});

describe('what changed in one entry', () => {
  it('sets what changed apart from what did not, and says when there was no day', () => {
    const fixed = row(9, 'q', 'changed', lot('BHP.AX', 50, 44.1, { currency: 'AUD', purchase_date: null }), lot('BHP.AX', 50, 41.4, { currency: 'AUD', purchase_date: '2027-02-04' }), '2027-02-09T08:40:00Z');
    expect(entryWords(fixed)).toBe('Price paid, A$44.10 to A$41.40, and 1 more');
    expect(fieldsOf(fixed).filter(({ changed }) => changed)).toEqual([
      { name: 'Price paid', before: 'A$44.10', after: 'A$41.40', changed: true },
      { name: 'Day bought', before: 'No day', after: '4 Feb 2027', changed: true },
    ]);
    expect(fieldsOf(fixed).filter(({ changed }) => !changed).map(({ name, after }) => `${name} ${after}`)).toEqual(['Shares 50', 'Fee A$5.00', 'Currency Australian dollars']);
  });

  it('names a ticker only when the ticker is what changed', () => {
    const renamed = row(9, 'q', 'changed', lot('FB', 5, 300), lot('META', 5, 300), '2027-02-09T08:40:00Z');
    expect(entryWords(renamed)).toBe('Ticker, FB to META');
    expect(symbolHistory({ changes: [renamed], held: [] }, 'META', TODAY).now).toBe(5);
    expect(symbolHistory({ changes: [renamed], held: [] }, 'FB', TODAY).now).toBe(0);
    expect(fieldsOf(LESS).some(({ name }) => name === 'Ticker')).toBe(false);
  });

  it('starts a corrected ticker on the day it was corrected, when the purchase was added since the record began', () => {
    const added = row(1, 'q', 'added', null, lot('FB', 5, 300), '2027-02-08T08:40:00Z');
    const renamed = row(2, 'q', 'changed', lot('FB', 5, 300), lot('META', 5, 300), '2027-02-09T08:40:00Z');
    expect(symbolHistory({ changes: [added, renamed], held: [] }, 'META', TODAY)).toMatchObject({ older: false, since: '2027-02-09', now: 5 });
    // With no "added" row it was there before the record, whatever it was called.
    expect(symbolHistory({ changes: [renamed], held: [] }, 'META', TODAY)).toMatchObject({ older: true, since: '2027-01-01' });
  });
});

describe('reading a row', () => {
  const good = { id: 1, position_id: 'a', what: 'added', before: null, after: lot('NVDA', 10, 130), changed_at: '2027-01-11T22:00:00Z' };
  it('reads figures the database sends as words', () => {
    expect(changeOf({ ...good, id: '7', after: lot('NVDA', null, null, { quantity: '0.123456', average_buy_price: '130.5' }) })).toMatchObject({ id: 7, after: { shares: 0.123456, price: 130.5 } });
  });
  it.each([['a kind it does not know', { what: 'sold' }], ['no time', { changed_at: null }], ['a time that is not one', { changed_at: 'soon' }], ['neither side', { after: null }], ['no purchase', { position_id: null }]])('refuses a row with %s', (_why, over) => {
    expect(changeOf({ ...good, ...over })).toBeNull();
  });
});

it('puts every company under the month it was saved in, newest first', () => {
  expect(byMonth(FOUR).map(({ month, changes }) => `${month}: ${changes.map(({ id }) => id).join(' ')}`)).toEqual(['May 2027: 4', 'March 2027: 3 2', 'January 2027: 1']);
});
