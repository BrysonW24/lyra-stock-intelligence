// @vitest-environment jsdom
/**
 * The insider trades the morning job saved, on every page that shows them. The company is made up:
 * tests/fixtures/saved-insider-trades.json holds its Form 4s as SEC sends them and the row the job saves from them
 * (tests/test_saved_insider_trades.py holds the job to that row).
 */
import { readFileSync } from 'node:fs';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InsiderFilingsPanel } from '@/components/tickers/InsiderFilingsPanel';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import { insiderLine } from '@/lib/ticker-more';

type Payload = Record<string, unknown>;
const { db, store } = vi.hoisted(() => ({
  db: { set: true, down: false, asked: 0, rows: [] as { checksum: string; payload: Record<string, unknown> }[] },
  store: new Map<string, unknown>(),
}));
vi.mock('@/lib/supabase/server', () => ({
  // No scan has stored this company's trades, so every read goes past it.
  createSupabaseServerClient: async () => null,
  createSupabasePublicClient: () => {
    if (!db.set) return null;
    let rows = db.rows;
    const query = {
      select: () => query,
      eq: (_column: string, key: string) => { rows = rows.filter((row) => row.checksum === key); return query; },
      limit: () => query,
      abortSignal: async () => {
        db.asked += 1;
        return db.down ? { data: null, error: { code: '57014' } } : { data: rows.map(({ payload }) => ({ payload })), error: null };
      },
    };
    return { from: (table: string) => { if (table !== 'small_cap_source_events') rows = []; return query; } };
  },
}));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => { store.set(key, structuredClone(value)); return true; },
}));

const { sec: LIST, documents, row: SAVED } = JSON.parse(readFileSync('tests/fixtures/saved-insider-trades.json', 'utf8')) as {
  sec: { cik: string }; documents: Record<string, string>; row: { checksum: string; symbol: string; payload: Payload };
};
const NAME = SAVED.symbol;
const SAVED_AT = SAVED.payload.readAt as string;
const NOW = Date.parse(SAVED_AT) + 3_600_000;
const save = (payload: Payload) => { db.rows = [{ checksum: SAVED.checksum, payload: { ...SAVED.payload, ...payload } }]; };

const sec = vi.fn(async (url: string | URL | Request) => {
  const asked = String(url);
  if (asked.endsWith('company_tickers.json')) return Response.json({ 0: { cik_str: Number(LIST.cik), ticker: NAME } });
  if (asked.includes('/submissions/')) return Response.json(LIST);
  const document = documents[asked.split('/').pop()!];
  return document ? new Response(document) : new Response('', { status: 404 });
});

let live: typeof import('@/lib/emerging-winner/insider-filings');
let form4: typeof import('../form4');
beforeEach(async () => {
  Object.assign(db, { set: true, down: false, asked: 0 });
  save({});
  store.clear();
  sec.mockClear();
  vi.stubGlobal('fetch', sec);
  vi.stubEnv('ENABLE_SAVED_INSIDER_TRADES', 'true');
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  // Each test is a server that has just started, with nothing in its memory.
  vi.resetModules();
  [live, form4] = [await import('@/lib/emerging-winner/insider-filings'), await import('../form4')];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const askedNobody = () => expect(sec).not.toHaveBeenCalled();
const panel = (read: InsiderFilingsRead) => render(<InsiderFilingsPanel read={read} />).container.textContent ?? '';

it('gives a page the same trades as asking SEC does', async () => {
  const saved = await form4.readForm4FromSec(NAME);
  askedNobody();
  vi.stubEnv('ENABLE_SAVED_INSIDER_TRADES', '');
  const asked = await form4.readForm4FromSec(NAME, { spacingMs: 0 });
  expect(sec).toHaveBeenCalled();
  // Only the times SEC was read differ.
  const plain = (read: unknown) => JSON.parse(JSON.stringify(read).replace(/"(readAt|read_at)":"[^"]+"/g, '"$1":""'), (key, value) => (key === 'accession' ? undefined : value));
  expect(plain(saved)).toEqual({ ...plain(asked), saved: true });
  expect(saved).toMatchObject({ status: 'available', readAt: SAVED_AT, filingsInWindow: 7, notRead: 2 });
});

describe('with the switch on', () => {
  it('no read asks SEC, whatever is or is not saved', async () => {
    for (const down of [false, true]) {
      db.down = down;
      for (const symbol of [NAME, 'NVDA', 'BRK.B', 'BHP.AX']) await Promise.all([live.getInsiderFilings(symbol), live.getInsiderFilingsKept(symbol)]);
    }
    db.set = false;
    expect(await live.getInsiderFilings('AMD')).toEqual({ status: 'not-saved' });
    askedNobody();
    expect(store.size).toBe(0);
  });

  it('shows each filing with its day, its SEC link and when SEC was read, and how many were not read', async () => {
    const read = await live.getInsiderFilings(NAME);
    expect(await live.getInsiderFilingsKept(NAME)).toEqual(read);
    expect(insiderLine(read, { dated: true })).toBe('1 purchase and 3 sales in the 90 days to 27 Dec 2026, more not read');
    const { container } = render(<InsiderFilingsPanel read={read} />);
    expect(container.textContent).toContain('Filed 24 Dec 2026');
    expect(container.textContent).toContain('Read from SEC EDGAR');
    expect(container.textContent).toContain('2 more Form 4 filings in the window were not read.');
    expect([...container.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(['nine', 'five', 'three'].map((name) => expect.stringMatching(new RegExp(`^https://www\\.sec\\.gov/Archives/edgar/data/11/\\d{18}/${name}\\.xml$`))));
    expect(db.asked).toBe(1);
  });

  it('a row some days old still says which 90 days it covers and when SEC was read', async () => {
    vi.setSystemTime(NOW + 5 * 86_400_000);
    const read = await live.getInsiderFilings(NAME);
    expect(read).toMatchObject({ status: 'available', predictedAt: SAVED_AT });
    expect(insiderLine(read, { dated: true })).toBe('1 purchase and 3 sales in the 90 days to 27 Dec 2026, more not read');
    const { container } = render(<InsiderFilingsPanel read={read} />);
    expect(container.textContent).toContain('in the 90 days before they were read');
    expect(container.querySelector('time')?.getAttribute('datetime')).toBe(SAVED_AT);
    askedNobody();
  });

  it.each([
    ['nothing saved for the company', () => { db.rows = []; }],
    ['filings listed and none of them saved', () => save({ filings: [] })],
    ['nothing saved for a week', () => save({ readAt: new Date(NOW - 7 * 86_400_000).toISOString() })],
  ])('%s: not saved, never "no trades"', async (_case, given) => {
    given();
    const read = await live.getInsiderFilings(NAME);
    expect(read).toEqual({ status: 'not-saved' });
    expect(insiderLine(read, { dated: true })).toBe('Not saved yet');
    expect(panel(read)).toContain("Lyra has not saved this company's insider trades yet, so none are shown.");
    expect(panel(read)).not.toMatch(/No open-market|could not be read/);
  });

  it('says no trades only of a window that was read in full', async () => {
    const quiet = (SAVED.payload.filings as Payload[]).map((filing) => ({ ...filing, transactions: [] }));
    save({ filings: quiet });
    const some = panel(await live.getInsiderFilings(NAME));
    expect(some).toContain('The Form 4 filings read so far hold no open-market trades.');
    expect(some).not.toContain('No open-market Form 4 trades were recorded');
    vi.resetModules();
    live = await import('@/lib/emerging-winner/insider-filings');
    save({ filings: quiet, window: quiet.length });
    expect(panel(await live.getInsiderFilings(NAME))).toContain('No open-market Form 4 trades were recorded in the 90-day window.');
    vi.resetModules();
    live = await import('@/lib/emerging-winner/insider-filings');
    save({ filings: [], window: 0 });
    expect(insiderLine(await live.getInsiderFilings(NAME))).toBe('No open-market trades in the last 90 days');
  });

  it.each([['not-listed', 'not-us'], ['unclear', 'unclear']])('a company saved as %s is said to be so, with none of its older trades', async (state, status) => {
    save({ state });
    expect(await live.getInsiderFilings(NAME)).toEqual({ status });
  });

  it('a database that does not answer is a page that did not load, not a company with no trades', async () => {
    db.down = true;
    expect(await live.getInsiderFilingsKept(NAME)).toBeNull();
    const read = await live.getInsiderFilings(NAME);
    expect(insiderLine(read)).toBe('Did not load');
    // The SEC was not asked, so it is not blamed.
    const words = render(<InsiderFilingsPanel read={read} />).container.textContent;
    expect(words).toContain("Lyra's saved insider trades did not load, so none are shown.");
    expect(words).not.toContain('could not be read');
  });

  it('a row that is not what the job writes is not shown', async () => {
    save({ filings: [{ filed: '2026-12-24', url: 'https://example.com/x.xml', read_at: SAVED_AT, transactions: [] }] });
    expect(await live.getInsiderFilings(NAME)).toEqual({ status: 'unavailable', saved: true });
  });
});

it.each([[undefined, false], ['', false], ['false', false], ['1', false], ['true', true], [' true ', true]])('the switch %s is on: %s', async (value, on) => {
  vi.stubEnv('ENABLE_SAVED_INSIDER_TRADES', value);
  await form4.readForm4FromSec(NAME, { spacingMs: 0 });
  expect(db.asked > 0).toBe(on);
  expect(sec.mock.calls.length > 0).toBe(!on);
});
