import { describe, expect, it, vi } from 'vitest';
import type { FilingRow } from '@/lib/investor-filings';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { board, quiet, eightAm, APP } from './read-fixtures';
import { fundCandidates, morningFundMove } from '../fund-moves';
import { composeMorning, NOTE_CHARS, withLeftOut } from '../morning-note';
import { composeRead, visibleLength } from '../daily-read';
import { morningFunds } from '../fund-source';
import { marketSections } from '../full-read';

const date = '2026-11-17';
const ms = eightAm(date);
type Position = NonNullable<FilingRow['positions']>[number];
const original = { previous_period_end: '2026-06-30', previous_accession: '0001536411-26-000006', comparison_verified: true };
const delta: Position = { ...original, cusip: '247361702', symbol: 'DAL', name: 'Delta', prev_weight_pct: 1.297064, weight_pct: 0,
  action: 'exit', shares: 0, prev_shares: 603000, comparison_only: true };
const united = { ...delta, symbol: 'UAL', name: 'United', cusip: '910047109', prev_weight_pct: 2.482282, prev_shares: 794795, comparison_only: false };
const file = (positions: Position[], patch: Partial<FilingRow> = {}): FilingRow => ({
  manager_id: 'duquesne-family-office', period_end: '2026-09-30', filing_date: '2026-11-16', form: '13F-HR', cik: '1536411',
  accession: '0001536411-26-000011', options: [], positions, ...patch,
});
const apple: Position = { ...original, cusip: '037833100', symbol: 'AAPL', name: 'Apple', prev_weight_pct: 0, weight_pct: 2, action: 'new', shares: 150, prev_shares: 0 };
const increased = { ...apple, prev_shares: 100, prev_weight_pct: 1.5, action: 'increase' };
const input = (...funds: FilingRow[]) => ({ ...quiet(board('2026-11-16')), funds });
const pair = file([delta, united]);
const sample = input(pair);
const all = () => true;
const morning = { date, slot: 'morning' as const };

describe('one filing story within a scheduled read', () => {
  it('combines two exits at prior weights and identifies the manager, dates and both source filings', () => {
    const before = composeMorning(date, ms, input(), APP)!;
    const long = composeMorning(date, ms, sample, APP)!;
    const short = composeRead(morning, ms, sample, APP)!;
    expect(long.messages).toHaveLength(before.messages.length);
    expect(visibleLength(short.html)).toBeLessThanOrEqual(1500);
    for (const text of [long.messages.join(' '), short.html]) {
      expect(text.match(/Fund moves/g)).toHaveLength(1);
      for (const term of ['Druckenmiller', 'Duquesne', 'DAL', 'UAL', '1,397,795', '3.8%', '30 June 2026', '30 Sept 2026', '16 Nov 2026', '0001536411-26-000006', '0001536411-26-000011']) {
        expect(text.replace('30 Jun ', '30 June ').replace('30 Sep ', '30 Sept ')).toContain(term);
      }
      expect(text).not.toMatch(/sold|dumped|bought/);
    }
    expect(long.keys.flat()).toContain('fund/duquesne-family-office/2026-09-30');
    expect(short.keys).toContain('fund/duquesne-family-office/2026-09-30');
    expect(composeMorning(date, ms, { ...sample, previous: new Set(long.keys.flat()) }, APP)!.messages.join()).not.toContain('Fund moves');
    expect(composeRead(morning, ms, { ...sample, previous: new Set(short.keys) }, APP)!.html).not.toContain('Fund moves');
  });
  describe('a move the morning message has no room for', () => {
    const LINE = '1 fund move left out, <a href="' + APP + '/investors?manager=duquesne-family-office">see Lyra</a>';
    /** A morning with five filings from companies whose names are this long, to fill the message. */
    const filled = (chars: number, funds: FilingRow[]) => {
      const names = ['MSFT', 'NVDA', 'AMD', 'AVGO', 'ORCL'];
      return { ...input(...funds), companies: names.map((symbol) => ({ symbol, company_name: symbol + ' ' + 'x'.repeat(chars) })),
        reports: names.map((symbol, i) => ({ symbol, form: '8-K', covers: 'material agreement', url: 'https://www.sec.gov/Archives/edgar/data/1/' + i + '.htm',
          filed: '2026-11-16T20:0' + i + ':00Z', readAt: '2026-11-16T20:30:00Z' })) } as unknown as ReturnType<typeof input>;
    };
    const notes = Array.from({ length: 700 }, (_, chars) => ({ without: composeMorning(date, ms, filled(chars, []), APP)!, note: composeMorning(date, ms, filled(chars, [pair]), APP)! }));
    const told = (n: { note: { messages: string[] } }) => n.note.messages.join('\n').includes('Fund moves');
    const said = (n: { note: { messages: string[] } }) => n.note.messages.join('\n').includes(LINE);

    it('says one was left out, once, with a link to that manager', () => {
      const left = notes.filter(said);
      expect(left.length).toBeGreaterThan(0);
      for (const { note } of left) {
        expect(note.messages.join('\n').split('left out')).toHaveLength(2);
        expect(note.messages.join('\n')).not.toContain('Fund moves');
        // Not told, so not marked as told: it can still be told on a later morning.
        expect(note.keys.flat().join()).not.toContain('fund/');
      }
    });
    it('never does both, adds a message or passes the limit', () => {
      for (const n of notes) {
        expect(told(n) && said(n)).toBe(false);
        expect(n.note.messages).toHaveLength(n.without.messages.length);
        expect(n.note.keys).toHaveLength(n.note.messages.length);
        for (const html of n.note.messages) expect(visibleLength(html)).toBeLessThanOrEqual(NOTE_CHARS);
      }
    });
    it('is silent only when no message has room for the line', () => {
      for (const n of notes.filter((x) => !told(x) && !said(x))) {
        for (const html of n.note.messages) expect(visibleLength(html)).toBeGreaterThan(NOTE_CHARS - 35);
      }
    });
    it('goes above the closing link, or into an earlier message when the last is full', () => {
      const note = (first: string, last: string) => ({ label: 'x', messages: [first, last + '\n\nclosing link'], keys: [['a'], ['b']] });
      expect(withLeftOut(note('one', 'two'), 'LEFT').messages).toEqual(['one', 'two\n\nLEFT\n\nclosing link']);
      const full = 'x'.repeat(NOTE_CHARS - 15);
      expect(withLeftOut(note('one', full), 'LEFT').messages).toEqual(['one\n\nLEFT', full + '\n\nclosing link']);
      const packed = note('y'.repeat(NOTE_CHARS), full);
      expect(withLeftOut(packed, 'LEFT')).toEqual(packed);
    });
    it('is not said when there was no move, or when the move is in the message', () => {
      for (const { without } of notes) expect(without.messages.join()).not.toContain('left out');
      expect(composeMorning(date, ms, sample, APP)!.messages.join()).not.toContain('left out');
    });
  });
  it('shows prior weights on the full read instead of filtering exits with current weight zero', () => {
    const section = marketSections(sample, ms, date).find(s => s.id === 'filings')!;
    expect(section.rows).toContainEqual(expect.objectContaining({ title: expect.stringContaining('DAL'), meta: expect.stringContaining('1.3%') }));
    expect(section.rows).toContainEqual(expect.objectContaining({ title: expect.stringContaining('UAL'), meta: expect.stringContaining('2.5%') }));
  });
  it('covers new holdings and material increases, and ignores small increases, split-sized jumps and shrinking weights', () => {
    expect(morningFundMove(input(file([apple])), ms, all)?.html).toContain('newly reported');
    expect(morningFundMove(input(file([increased])), ms, all)?.html).toContain('50% more');
    for (const patch of [{ shares: 119 }, { shares: 200 }, { weight_pct: 1.2 }]) {
      expect(morningFundMove(input(file([{ ...increased, ...patch }])), ms, all)).toBeNull();
    }
  });
  it('pairs different sector directions within one manager only', () => {
    const shift = morningFundMove(input(file([apple, delta])), ms, all)!;
    expect(shift.html).toMatch(/Technology.*Industrials/);
    expect(shift.html).toContain('CC BY-SA');
    expect(fundCandidates(input(file([apple, { ...delta, symbol: 'MSFT' }])), ms, all).map(m => m.kind)).not.toContain('rotation');
  });
  it('requires two different filers for the same security and period and provides the two filings', () => {
    const first = file([apple]);
    const second = file([increased], { manager_id: 'coatue-management', cik: '1135730', accession: '0001135730-26-000087' });
    const together = morningFundMove(input(first, second), ms, all)!;
    expect(together.html).toContain('both reported');
    expect(together.html).toContain('0001135730-26-000087');
    expect(together.html).toContain('0001536411-26-000011');
    expect(together.keys).toHaveLength(3);
    for (const bad of [first, { ...second, period_end: '2026-06-30' }, { ...second, positions: [{ ...increased, cusip: '000000009' }] }]) {
      expect(morningFundMove(input(first, bad), ms, all)?.html).not.toContain('both reported');
    }
  });
  it('honours mutes and never repeats in a later edition', () => {
    expect(composeRead(morning, ms, { ...sample, mutedSymbols: ['DAL', 'UAL'] }, APP)?.html).not.toContain('Fund moves');
    expect(composeMorning(date, ms, { ...sample, mutedSymbols: ['DAL'] }, APP)!.messages.join()).not.toContain('DAL');
    for (const slot of ['noon', 'evening'] as const) expect(composeRead({ date, slot }, ms, sample, APP)?.html).not.toContain('Fund moves');
    expect(morningFundMove(sample, eightAm('2026-12-28'), all)).toBeNull();
  });
  it('skips incomplete, stale, foreign, amended, option-only or ambiguous comparisons', () => {
    for (const patch of [{ cik: '999' }, { filing_date: '2026-11-17' }, { filing_date: '2026-11-13' }, { form: '13F-HR/A' }, { accession: 'bad' }]) {
      expect(morningFundMove(input(file([delta], patch)), ms, all)).toBeNull();
    }
    for (const patch of [{ comparison_verified: false }, { previous_period_end: '2026-03-31' }, { action: 'options_only' },
      { share_class: 'debt' }, { weight_pct: 1 }, { prev_weight_pct: null }, { symbol: '<b>' }, { prev_shares: -2 }]) {
      expect(morningFundMove(input(file([{ ...delta, ...patch }])), ms, all)).toBeNull();
    }
  });
  it('does not turn a missing latest position into an exit or cite an older filing as a fresh move', () => {
    const missing = file([{ ...delta, shares: null, action: 'exit' } as Position]);
    expect(morningFundMove(input(missing), ms, all)).toBeNull();
    const older = file([delta], { filing_date: '2026-11-10' });
    expect(morningFundMove(input(older), ms, all)).toBeNull();
    const current = morningFundMove(input(file([delta])), ms, all)!;
    expect(current.html).toContain('Trade dates unknown');
    expect(current.html).toContain('SEC filed');
    expect(current.html).toContain('0001536411-26-000006');
    expect(current.html).toContain('0001536411-26-000011');
  });

  it('reads saved filings only for mornings and tolerates an unavailable table', async () => {
    const db = { from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockResolvedValueOnce({ data: [pair] }).mockRejectedValueOnce(Error('offline')) };
    const client = db as unknown as SupabaseLike;
    for (const kind of ['evening', 'noon']) expect(await morningFunds(client, kind)).toEqual([]);
    expect(db.from).not.toHaveBeenCalled();
    expect(await morningFunds(client, 'morning')).toEqual([pair]);
    expect(db.from).toHaveBeenCalledWith('investor_filings');
    expect(await morningFunds(client, 'morning')).toEqual([]);
  });
});
