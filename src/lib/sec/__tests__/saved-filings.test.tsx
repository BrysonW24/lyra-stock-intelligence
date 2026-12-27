// @vitest-environment jsdom
/**
 * The filing lists the nightly jobs saved, on every page and in every message that shows them. The filings are made up:
 * tests/fixtures/saved-filing-lists.json holds them as SEC sends a list and as the row the jobs save from it
 * (tests/test_saved_filing_lists.py holds the jobs to that row).
 */
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilingsView } from '@/components/filings/FilingsView';
import { companyReports } from '@/lib/circle/briefing-edition';
import type { LiveFilingsBoard } from '@/lib/sec/filings-live';
import { SCANNED_NAMES } from '@/lib/sec/names';

type Saved = { checksum: string; symbol: string; payload: Record<string, unknown> };
const { db, store } = vi.hoisted(() => ({
  db: { set: true, down: false, asked: 0, rows: [] as { checksum: string; symbol: string; payload: Record<string, unknown> }[] },
  store: new Map<string, unknown>(),
}));

/** The table as the database answers for it: only the rows asked for, and only the parts of them asked for. */
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => null,
  createSupabasePublicClient: () => {
    if (!db.set) return null;
    return {
      from: (table: string) => {
        let rows = table === 'small_cap_source_events' ? db.rows : [];
        let columns = '';
        const query = {
          select: (asked: string) => { columns = asked; return query; },
          eq: (column: string, value: unknown) => { rows = rows.filter((row) => row[column as 'checksum'] === value); return query; },
          in: (column: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[column as 'checksum'])); return query; },
          limit: (most: number) => { rows = rows.slice(0, most); return query; },
          abortSignal: async () => {
            db.asked += 1;
            if (db.down) return { data: null, error: { code: '57014' } };
            const part = (row: Saved, column: string): [string, unknown] => {
              const [, name, key] = /^(\w+):payload->(\w+)$/.exec(column) ?? [];
              return name && key ? [name, row.payload[key] ?? null] : [column, row[column as 'symbol']];
            };
            return { data: rows.map((row) => Object.fromEntries(columns.split(',').map((column) => part(row, column.trim())))), error: null };
          },
        };
        return query;
      },
    };
  },
}));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => { store.set(key, structuredClone(value)); return true; },
}));

const { sec: LIST, row: SAVED } = JSON.parse(readFileSync('tests/fixtures/saved-filing-lists.json', 'utf8')) as { sec: Record<string, unknown>; row: Saved };
const NAME = SAVED.symbol;
const [ONE, TWO, THREE] = SCANNED_NAMES.map(([symbol]) => symbol).filter((symbol) => symbol !== NAME) as [string, string, string];
const SAVED_AT = SAVED.payload.readAt as string;
const NOW = Date.parse('2026-12-26T21:45:00Z');
const save = (symbol: string, payload: Record<string, unknown> = {}): Saved => ({ ...SAVED, symbol, checksum: `sec-scanned-filings:${symbol}`, payload: { ...SAVED.payload, ...payload } });
const without = (symbol: string, state: string): Saved => ({ ...save(symbol), payload: { state, readAt: SAVED_AT } });

const sec = vi.fn(async (url: string | URL | Request) =>
  String(url).endsWith('company_tickers.json') ? Response.json({ 0: { cik_str: Number(LIST.cik), ticker: NAME } }) : Response.json(LIST));

let live: typeof import('../filings-live');
beforeEach(async () => {
  Object.assign(db, { set: true, down: false, asked: 0, rows: [SAVED] });
  store.clear();
  sec.mockClear();
  vi.stubGlobal('fetch', sec);
  vi.stubEnv('ENABLE_SAVED_FILING_LISTS', 'true');
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  // Each test is a server that has just started, with nothing in its memory.
  vi.resetModules();
  live = await import('../filings-live');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const askedNobody = () => expect(sec).not.toHaveBeenCalled();
const page = (board: LiveFilingsBoard) => render(<FilingsView live={board} read="10:50pm, 26 Dec" />).container.textContent ?? '';

describe('what the jobs save', () => {
  it('gives every page the same filings as asking SEC does', async () => {
    const all = async () => ({ board: (await live.readSecFilings({ nowMs: NOW })).rows, own: await live.keptFilingsOf(NAME, NOW), index: await live.keptFilingIndex(NAME), kept: (await live.keptRecentFilings(NOW))?.rows });
    const saved = await all();
    askedNobody();
    vi.stubEnv('ENABLE_SAVED_FILING_LISTS', '');
    const asked = await all();
    expect(sec).toHaveBeenCalled();
    // Only the time SEC was read differs, and it says so.
    const unread = (value: unknown) => JSON.parse(JSON.stringify(value).replace(/"readAt":"[^"]+"/g, '"readAt":""'));
    expect(unread(saved)).toEqual(unread(asked));
    expect(saved.board.map((filing) => `${filing.form} ${filing.filed}`)).toEqual(['8-K 2026-12-23', '8-K 2026-12-02']);
    expect(saved.board.every((filing) => filing.readAt === SAVED_AT)).toBe(true);
    // The reports are tied to each other over three years, and the list is known to be whole that far back.
    expect(saved.index!.filings.find((filing) => filing.form === '10-Q' && filing.period === '2026-09-26')).toMatchObject({ amendedBy: ['0000002488-26-000056'], prior: '0000002488-26-000042', yearEarlier: '0000002488-25-000050' });
    expect(saved.index!.reach).toBe('2023-11-03');
  });

  it('gives a message the same lines', async () => {
    const lines = async () => companyReports({ reports: (await live.readSecFilings({ nowMs: NOW })).rows, previous: new Set() }, NOW).map((line) => ({ ...line, readAt: '' }));
    const saved = await lines();
    vi.stubEnv('ENABLE_SAVED_FILING_LISTS', '');
    expect(saved).toEqual(await lines());
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ symbols: [NAME], at: '2026-12-23', said: 'signed a material agreement' });
  });
});

describe('with the switch on', () => {
  it('no read asks SEC, whatever is or is not saved', async () => {
    db.rows = [SAVED, without(ONE, 'not-listed'), without(TWO, 'unclear')];
    for (const down of [false, true]) {
      db.down = down;
      await Promise.all([live.readSecFilings(), live.keptRecentFilings().catch(() => null)]);
      for (const symbol of [NAME, ONE, TWO, THREE, 'PLUG']) await Promise.all([live.keptFilingsOf(symbol).catch(() => null), live.keptFilingIndex(symbol)]);
    }
    db.set = false;
    await live.readSecFilings();
    askedNobody();
    expect(store.size).toBe(0);
  });

  it('says how many companies have no list saved, and never counts them as having filed nothing', async () => {
    db.rows = [SAVED, without(TWO, 'unclear')];
    const board = await live.readSecFilings({ nowMs: NOW });
    expect(board).toMatchObject({ read: 2, pending: 0, notSaved: SCANNED_NAMES.length - 2, unavailable: false, unclear: [TWO], readAt: SAVED_AT });
    const words = page(board);
    expect(words).toContain(`Lyra has no saved list for ${SCANNED_NAMES.length - 2} more companies it scans, so anything they filed is missing here.`);
    expect(words).toContain('Filings: SEC EDGAR, read 10:50pm, 26 Dec');
    expect(words).toContain('Wednesday 23 Dec');
    expect(words).not.toContain('still being read');
    expect(await live.keptFilingsOf(THREE, NOW)).toBeNull();
    expect(await live.keptFilingIndex(THREE)).toBeNull();
  });

  it('says one in the singular', async () => {
    db.rows = SCANNED_NAMES.slice(1).map(([symbol]) => save(symbol));
    expect(page(await live.readSecFilings({ nowMs: NOW }))).toContain('Lyra has no saved list for 1 more company it scans, so anything it filed is missing here.');
  });

  it('shows no count at all when nothing has been saved yet', async () => {
    db.rows = [];
    const words = page(await live.readSecFilings({ nowMs: NOW }));
    expect(words).toContain('Lyra has not saved these filings yet.');
    expect(words).not.toMatch(/\b0\b|None of the|did not load/);
    expect(await live.keptRecentFilings(NOW)).toBeNull();
  });

  it('says the page did not load when the database does not answer', async () => {
    db.down = true;
    const board = await live.readSecFilings({ nowMs: NOW });
    expect(board).toMatchObject({ rows: [], unavailable: true });
    expect(board.notSaved).toBeUndefined();
    page(board);
    expect(screen.getByRole('alert').textContent).toContain('This page did not load.');
    await expect(live.keptFilingsOf(NAME, NOW)).rejects.toThrow();
  });

  it('keeps the last good lists, under their own time, through a moment the database is away', async () => {
    const first = await live.readSecFilings({ nowMs: NOW });
    db.down = true;
    expect(await live.readSecFilings({ nowMs: NOW + 3_600_000 })).toEqual(first);
  });

  it('drops a list no job has read for a week', async () => {
    const [week, day] = [7 * 86_400_000, 86_400_000];
    const at = Date.parse(SAVED_AT);
    expect((await live.readSecFilings({ nowMs: at + week - day })).read).toBe(1);
    expect((await live.readSecFilings({ nowMs: at + week })).read).toBe(0);
    expect(await live.keptFilingsOf(NAME, at + week)).toBeNull();
  });

  it('tells a message when each list was read, and which were not', async () => {
    db.rows = [SAVED, without(ONE, 'not-listed'), without(TWO, 'unclear')];
    const readAt = (await live.filingListsReadAt(NOW))!;
    expect(readAt.size).toBe(SCANNED_NAMES.length);
    expect([NAME, ONE, TWO, THREE].map((symbol) => readAt.get(symbol))).toEqual([SAVED_AT, SAVED_AT, null, null]);
    vi.resetModules();
    db.down = true;
    const down = await (await import('../filings-live')).filingListsReadAt(NOW);
    expect([...down!.values()].every((at) => at === null)).toBe(true);
    // Off, the app asks SEC itself and the messages are as they were.
    vi.stubEnv('ENABLE_SAVED_FILING_LISTS', '');
    expect(await live.filingListsReadAt(NOW)).toBeNull();
    askedNobody();
  });

  it('leaves out one row it cannot read and keeps the rest', async () => {
    db.rows = [SAVED, save(ONE, { recent: { form: ['8-K'] } }), save(TWO, { cik: null })];
    const board = await live.readSecFilings({ nowMs: NOW });
    expect(board).toMatchObject({ read: 1, unavailable: false });
    expect(new Set(board.rows.map((row) => row.symbol))).toEqual(new Set([NAME]));
  });

  it('asks the database once for a page that wants the same company twice', async () => {
    await Promise.all([live.keptFilingsOf(NAME, NOW), live.keptFilingIndex(NAME), live.keptFilingsOf(NAME, NOW)]);
    expect(db.asked).toBe(1);
  });
});

it.each([[undefined, false], ['', false], ['false', false], ['1', false], ['true', true], [' true ', true]])('the switch %s is on: %s', async (value, on) => {
  vi.stubEnv('ENABLE_SAVED_FILING_LISTS', value);
  await live.readSecFilings({ nowMs: NOW, spacingMs: 0 });
  expect(db.asked > 0).toBe(on);
  expect(sec.mock.calls.length > 0).toBe(!on);
});
