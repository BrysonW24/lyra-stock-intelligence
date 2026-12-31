// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookWords } from '@/components/research/question-words';
import { forgetOwner } from '@/lib/device-owner';
import type { EvidenceRead, FoundEvidence } from '@/lib/research-evidence-types';
import {
  archiveQuestion, bringBack, count, deleteQuestion, editQuestion, limitsFrom, newOnes, readQuestions, saveQuestion, sortEvidence, storeFound, tickerNow, withHits,
} from '@/lib/research-questions';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

const PLAIN = 'lyra.researchQuestions.v1';
const SAVED = new Date('2026-12-05T02:00:00Z');
const later = (day: string) => new Date(`${day}T02:00:00Z`);
const piece = (id: string, day: string, more: Partial<FoundEvidence> = {}): FoundEvidence => ({ id, title: `Title ${id}`, source: 'SEC filing', day, href: `https://www.sec.gov/${id}`, ...more });
const look = (items: FoundEvidence[], failed: string[] = []): EvidenceRead => ({ items, read: ['filings'], failed });
const save = () => saveQuestion({ symbol: 'AMD', company: 'Advanced Micro Devices', question: 'Will sales keep growing?', atSave: { price: 214.5, priceDay: '2026-12-04', score: 61, scoreDay: '2026-12-04' }, limits: limitsFrom('Closes under US$190\nScore under 50\nA big customer leaves', 'AMD') }, SAVED) as string;
const only = () => readQuestions().items[0]!;

beforeEach(() => { installMemoryStorage(); forgetOwner(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); forgetOwner(); });

describe('what would weaken it', () => {
  it('watches a price or a score and leaves any other line to the reader', () => {
    expect(limitsFrom('Closes under US$1,190.50\nscore below 50\n\nA big customer leaves.', 'AMD')).toEqual([
      { kind: 'price', under: 1190.5 }, { kind: 'score', under: 50 }, { kind: 'own', words: 'A big customer leaves' },
    ]);
    // Not read as a price: it says something about a price and more besides.
    expect(limitsFrom('Closes under US$190 for a month', 'AMD')).toEqual([{ kind: 'own', words: 'Closes under US$190 for a month' }]);
  });

  it('watches a price only in the money the company trades in', () => {
    expect(limitsFrom('Closes under A$190', 'AMD')).toEqual([{ kind: 'own', words: 'Closes under A$190' }]);
    expect(limitsFrom('Closes under US$40', 'BHP.AX')).toEqual([{ kind: 'own', words: 'Closes under US$40' }]);
    expect(limitsFrom('Closes under a$40', 'BHP.AX')).toEqual([{ kind: 'price', under: 40 }]);
    expect(limitsFrom('Closes under $40', 'BHP.AX')).toEqual([{ kind: 'price', under: 40 }]);
  });

  it('counts only a finished close after the save, and in the shares of that day', () => {
    save();
    const at = (closes: number[], done = true) => withHits(only(), { dates: ['2026-12-04', '2026-12-29', '2026-12-30'], closes, lastDayFinished: done }, () => 1, {})[0];
    expect(at([100, 200, 188.4])).toMatchObject({ hit: { day: '2026-12-30', at: 188.4 } });
    expect(at([100, 200, 188.4], false)).not.toHaveProperty('hit');
    expect(at([100, 200, 201])).not.toHaveProperty('hit');
    // After a 2-for-1 split US$190 is US$95 in today's shares.
    const split = (close: number, factor: number | null) => withHits(only(), { dates: ['2026-12-30'], closes: [close] }, () => factor, {})[0];
    expect(split(100, 2)).not.toHaveProperty('hit');
    expect(split(94, 2)).toHaveProperty('hit');
    // Splits not read: a halved price is not called a fall.
    expect(split(94, null)).not.toHaveProperty('hit');
  });

  it('counts a score only at a close after the save', () => {
    save();
    const at = (score: number, scoreDay: string) => withHits(only(), null, () => null, { score, scoreDay })[1];
    expect(at(48, '2026-12-04')).not.toHaveProperty('hit');
    expect(at(48, '2026-12-30')).toMatchObject({ hit: { day: '2026-12-30', at: 48 } });
  });

  it('finds the first close a score crossed at, after the save, though it has come back', () => {
    save();
    const at = (days: { day: string; score: number }[] | null, score = 68) => withHits(only(), null, () => null, { score, scoreDay: '2026-12-30' }, days)[1];
    expect(at([{ day: '2026-12-04', score: 40 }, { day: '2026-12-29', score: 50 }])).not.toHaveProperty('hit');
    expect(at([{ day: '2026-12-04', score: 40 }, { day: '2026-12-10', score: 49 }, { day: '2026-12-11', score: 42 }])).toMatchObject({ hit: { day: '2026-12-10', at: 49 } });
    // Still under it: the first day is kept, not the newest. With those days not read, no day is kept.
    expect(at([{ day: '2026-12-10', score: 47 }], 44)).toMatchObject({ hit: { day: '2026-12-10', at: 47 } });
    expect(at(null, 44)).not.toHaveProperty('hit');
  });
});

describe('what counts as new', () => {
  it('offers what was there at the save without calling it new, and calls what comes after new', () => {
    save();
    storeFound({ AMD: look([piece('a', '2026-12-04'), piece('old', '2026-03-01')]) }, new Date(SAVED.getTime() + 5_000));
    expect(newOnes(only())).toEqual([]);
    expect(only().evidence).toEqual([expect.objectContaining({ id: 'a', early: true })]);
    storeFound({ AMD: look([piece('b', '2026-12-24'), piece('a', '2026-12-04'), piece('old', '2026-03-01')]) }, later('2026-12-31'));
    expect(newOnes(only()).map(({ id }) => id)).toEqual(['b']);
    // Looking again finds nothing twice.
    storeFound({ AMD: look([piece('b', '2026-12-24'), piece('a', '2026-12-04')]) }, later('2026-12-31'));
    expect(only().evidence).toHaveLength(2);
  });

  it('finds a purchase filed after the save for a day before it, and not an old filing read late', () => {
    save();
    storeFound({ AMD: look([]) }, new Date(SAVED.getTime() + 5_000));
    storeFound({ AMD: look([piece('buy', '2026-12-03', { late: true }), piece('report', '2026-11-03')]) }, later('2026-12-10'));
    expect(newOnes(only()).map(({ id }) => id)).toEqual(['buy']);
  });

  it('keeps what a part-failed look found and does not say it was checked', () => {
    save();
    storeFound({ AMD: look([piece('b', '2026-12-24')], ['headlines']) }, later('2026-12-31'));
    expect(newOnes(only())).toHaveLength(1);
    expect(only().checkedAt).toBeUndefined();
    storeFound({ AMD: look([piece('b', '2026-12-24')]) }, later('2026-12-31'));
    expect(newOnes(only())).toHaveLength(1);
    expect(only().checkedAt).toBe('2026-12-31T02:00:00.000Z');
  });

  it('keeps the days nobody looked at after five weeks away, and the look after that does not lose them', () => {
    save();
    const all = (items: FoundEvidence[]): EvidenceRead => ({ items, read: ['filings', 'insider purchases', 'headlines'], failed: [] });
    storeFound({ AMD: all([]) }, new Date(SAVED.getTime() + 5_000));
    storeFound({ AMD: all([]) }, later('2026-12-14'));
    expect(only().brokenTo).toBeUndefined();
    storeFound({ AMD: all([]) }, later('2027-01-18'));
    expect(only().brokenTo).toEqual({ headlines: '2027-01-08', filings: '2026-12-19' });
    storeFound({ AMD: all([]) }, later('2027-01-19'));
    expect(only().brokenTo).toEqual({ headlines: '2027-01-08', filings: '2026-12-19' });
    const words = lookWords(only(), all([]), false);
    expect([words.headline, words.missing]).toEqual(['Nothing new since Fri 8 Jan', 'Headlines from before Fri 8 Jan and filings from before Sat 19 Dec may be missing.']);
  });

  it('counts the break from the save when no look was ever complete', () => {
    save();
    storeFound({ AMD: { items: [], read: ['headlines'], failed: [] } }, later('2027-01-18'));
    expect(only().brokenTo).toEqual({ headlines: '2027-01-08' });
  });

  it('follows a changed ticker, and looks for nothing for a company that was bought', () => {
    expect([tickerNow('PSTG'), tickerNow('ANSS'), tickerNow('AMD')]).toEqual(['P', null, 'AMD']);
  });
});

describe('the record', () => {
  it('is sorted by the reader, and a piece can be sorted again', () => {
    const id = save();
    storeFound({ AMD: look([piece('b', '2026-12-24')]) }, later('2026-12-31'));
    expect(sortEvidence(id, 'b', 'weakens')).toBe(true);
    expect([count(only(), 'weakens'), newOnes(only()).length]).toEqual([1, 0]);
    sortEvidence(id, 'b', null);
    expect(newOnes(only())).toHaveLength(1);
  });

  it('is frozen by the archive, looks again once brought back, and keeps the words it was archived with', () => {
    const id = save();
    expect(archiveQuestion(id, 'held', ' It settled. ', { price: 221.3 }, 1, later('2026-12-20'))).toBe(true);
    const frozen = JSON.stringify(only());
    storeFound({ AMD: look([piece('b', '2026-12-24')]) }, later('2026-12-31'));
    expect(sortEvidence(id, 'b', 'backs')).toBe(false);
    expect(editQuestion(id, 'Another', [])).toBe(false);
    expect(JSON.stringify(only())).toBe(frozen);
    expect(bringBack(id)).toBe(true);
    expect(only()).toMatchObject({ before: { outcome: 'held', why: 'It settled.' } });
    storeFound({ AMD: look([piece('b', '2026-12-24')]) }, later('2026-12-31'));
    expect(newOnes(only())).toHaveLength(1);
    expect(deleteQuestion(id)).toBe(true);
    expect(readQuestions()).toMatchObject({ state: 'read', items: [] });
  });

  it('keeps the day a limit was crossed when the words are edited around it', () => {
    const id = save();
    const crossed = only().limits.map((limit) => (limit.kind === 'price' ? { ...limit, hit: { day: '2026-12-30', at: 188.4 } } : limit));
    window.localStorage.setItem(PLAIN, JSON.stringify([{ ...only(), limits: crossed }]));
    editQuestion(id, 'Will it?', limitsFrom('Closes under US$190\nScore under 40', 'AMD'), later('2026-12-31'));
    expect(only().limits).toEqual([expect.objectContaining({ kind: 'price', hit: { day: '2026-12-30', at: 188.4 } }), { kind: 'score', under: 40, since: '2026-12-30' }]);
  });
});

describe('a limit and the day it counts from', () => {
  it('counts the first US close after an edit made on a Sydney afternoon', () => {
    const id = save();
    // 3pm on 31 Dec in Sydney is 11pm on 30 Dec in New York: the close of the 31st is still to come.
    editQuestion(id, 'Will it?', limitsFrom('Closes under US$180', 'AMD'), new Date('2026-12-31T04:00:00Z'));
    const [limit] = withHits(only(), { dates: ['2026-12-30', '2026-12-31'], closes: [170, 175] }, () => 1, {});
    expect(limit).toMatchObject({ since: '2026-12-30', hit: { day: '2026-12-31', at: 175 } });
  });

  it('keeps the limit in the same shares as the close that crossed it', () => {
    save();
    const [limit] = withHits(only(), { dates: ['2026-12-30'], closes: [90] }, () => 2, {});
    expect(limit).toMatchObject({ under: 190, hit: { at: 90, under: 95 } });
  });
});

describe('storage', () => {
  it('says so when it is full or cannot be read, and never writes over what it cannot read', () => {
    window.localStorage.setItem(PLAIN, '[{"id":1}]');
    expect(readQuestions().state).toBe('unread');
    expect(save()).toBeNull();
    expect(window.localStorage.getItem(PLAIN)).toBe('[{"id":1}]');
    window.localStorage.clear();
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(save()).toBeNull();
  });

  it('keeps a visitor\'s questions apart on a site with accounts', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    forgetOwner();
    save();
    expect(window.localStorage.getItem(PLAIN)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(`${PLAIN}:visitor`)!)).toHaveLength(1);
  });
});

describe('the same question saved twice', () => {
  const again = (more: Partial<Parameters<typeof saveQuestion>[0]> = {}) =>
    saveQuestion({ symbol: 'AMD', question: '  will sales   keep growing? ', atSave: { price: 230 }, limits: [], ...more }, later('2026-12-20'));

  it('opens the one already kept, with the figures and the limits of the first save', () => {
    const first = save();
    const before = only();
    expect(again()).toBe(first);
    expect(readQuestions().items).toEqual([before]);
  });

  it('keeps a limit typed the second time, counted from that day', () => {
    const first = save();
    const had = only().limits;
    expect(again({ limits: [...had, { kind: 'price', under: 150 }] })).toBe(first);
    expect(readQuestions().items).toHaveLength(1);
    expect(only().limits).toEqual([...had, { kind: 'price', under: 150, since: '2026-12-19' }]);
  });

  it('is a new question for another company, other words, or once the first is archived', () => {
    const first = save() as string;
    expect(again({ symbol: 'MSFT' })).not.toBe(first);
    expect(again({ question: 'Will margins hold?' })).not.toBe(first);
    archiveQuestion(first, 'held', '', {}, 1);
    expect(again()).not.toBe(first);
    expect(readQuestions().items).toHaveLength(4);
  });

  it('gives no id when the added limit could not be stored', () => {
    save();
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(again({ limits: [{ kind: 'price', under: 150 }] })).toBeNull();
  });
});
