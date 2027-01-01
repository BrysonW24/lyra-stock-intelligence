/**
 * The /briefing page reads both briefings Lyra publishes: the paid one's rows from the database and
 * the free one from the updates store. One per date, newest first, the paid one kept where both
 * exist; either source failing leaves the other; and a demo deployment's sample book is never used
 * to order a briefing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredBriefing } from '@/lib/updates/store';
import { lastBriefingEvening } from '@/lib/briefing-schedule';
import { bookFor } from '@/lib/updates/book';

const state = vi.hoisted(() => ({
  rows: null as null | Array<{ started_at: string; finished_at: string; payload: unknown }>,
  storeOn: true,
  storeFails: false,
  stored: [] as StoredBriefing[],
  /** What the database kept while the store was away. */
  saved: 'unreadable' as StoredBriefing[] | 'unreadable',
  host: 'lyra.vivacityai.com.au',
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: state.host }) }));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    if (state.rows === null) return null;
    const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: async () => ({ data: state.rows, error: null }) };
    return { from: () => chain };
  },
}));

vi.mock('@/lib/updates/store', () => ({
  updatesAvailable: () => state.storeOn,
  loadRecentBriefings: async () => {
    if (state.storeFails) throw new Error('unreachable');
    return state.stored;
  },
}));

vi.mock('@/lib/updates/saved-briefing', () => ({ loadBriefingCopies: async (limit: number) => (state.saved === 'unreadable' ? state.saved : state.saved.slice(0, limit)) }));

import { getBriefings, readLatestBriefing } from '../briefing-live';
import { resetEditionsForTests, toPublicEdition } from '../briefing-public';

const ITEM = {
  headline: 'Constellation (Nasdaq: CEG)',
  theme: 'nuclear-uranium',
  desk: 'news',
  listed: true,
  ticker: 'CEG',
  what_happened: 'Google signed a 20-year agreement for 890 MW.',
  why_it_matters: 'A concrete AI-power development.',
  risks: 'Construction and approvals.',
  sources: [{ label: 'Constellation', url: 'https://www.constellationenergy.com/newsroom/x' }],
};

const paidRow = (date: string) => ({ started_at: `${date}T09:20:00Z`, finished_at: `${date}T09:24:00Z`, payload: { date, items: [ITEM], model: 'claude-opus-5-5', searches: 12, fetches: 6 } });
const freeEntry = (date: string): StoredBriefing => ({
  kind: 'briefing',
  date,
  publishedAt: `${date}T09:40:00.000Z`,
  payload: { date, items: [{ ...ITEM, headline: `Free ${date}` }], model: 'gemma-4-e4b-qat', provider: 'local', fetches: 9, fun_fact: { text: 'A fact.', source: 'Example', url: 'https://facts.example/1' } },
});

describe('getBriefings', () => {
  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    // Friday 20 Nov, just after the Sydney evening slot.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'));
    state.rows = null;
    state.storeOn = true;
    state.storeFails = false;
    state.stored = [];
    state.saved = 'unreadable';
  });

  it('merges both, one per date, newest first, keeping the paid briefing where both exist', async () => {
    state.rows = [paidRow('2026-11-18'), paidRow('2026-11-17')];
    state.stored = [freeEntry('2026-11-19'), freeEntry('2026-11-18')];
    const { briefings, source } = await getBriefings(7);
    expect(source).toBe('live');
    expect(briefings.map((b) => `${b.date}:${b.provider || 'paid'}`)).toEqual(['2026-11-19:local', '2026-11-18:paid', '2026-11-17:paid']);
    expect(briefings[0]).toMatchObject({ model: 'gemma-4-e4b-qat', pagesOpened: 9, funFact: { text: 'A fact.' } });
    expect(briefings[1]).toMatchObject({ model: 'claude-opus-5-5', provider: '', funFact: null });
  });

  it('shows the free briefing alone when there is no database, and the paid one alone when the store fails', async () => {
    state.stored = [freeEntry('2026-11-19')];
    expect((await getBriefings()).briefings.map((b) => b.date)).toEqual(['2026-11-19']);
    expect(await getBriefings()).toMatchObject({ source: 'live', failed: false });
    state.rows = [paidRow('2026-11-18')];
    state.storeFails = true;
    // What the database holds still shows, and the store's silence is said: it can hold a newer one.
    expect(await getBriefings()).toMatchObject({ source: 'live', failed: true });
    expect((await getBriefings()).briefings.map((b) => b.date)).toEqual(['2026-11-18']);
  });

  it('says there is none when neither has one', async () => {
    state.storeOn = false;
    expect(await getBriefings()).toEqual({ briefings: [], source: 'none', failed: false });
  });

  it('says it could not look, never that there is none, when a source did not answer and nothing was found', async () => {
    state.storeFails = true;
    expect(await getBriefings()).toEqual({ briefings: [], source: 'none', failed: true });
  });

  it('with the store away, shows the evenings the database kept and still says a newer one may be missing', async () => {
    state.storeFails = true;
    state.saved = [freeEntry('2026-11-20'), freeEntry('2026-11-19')];
    state.rows = [paidRow('2026-11-18')];
    const { briefings, source, failed } = await getBriefings();
    expect(briefings.map((b) => `${b.date}:${b.provider || 'paid'}`)).toEqual(['2026-11-20:local', '2026-11-19:local', '2026-11-18:paid']);
    expect({ source, failed }).toEqual({ source: 'live', failed: true });
    expect(await readLatestBriefing()).toMatchObject({ status: 'stored', briefing: { date: '2026-11-20' } });
    // None kept is not "none published": the store that would know did not answer.
    state.saved = [];
    state.rows = null;
    expect(await getBriefings()).toEqual({ briefings: [], source: 'none', failed: true });
    expect(await readLatestBriefing()).toEqual({ status: 'failed' });
  });

  it.each([
    ['2026-11-16T23:30:00Z', '2026-11-14'],
    ['2026-11-17T08:59:59Z', '2026-11-14'],
    ['2026-11-17T09:00:00Z', '2026-11-17'],
    ['2026-06-24T09:59:59Z', '2026-06-23'],
    ['2026-06-24T10:00:00Z', '2026-06-24'],
  ])('checks for a missing evening by the Sydney calendar at %s', (instant, expected) => {
    expect(lastBriefingEvening(new Date(instant))).toBe(expected);
  });

  it('keeps the shared edition once the primary store has caught up', async () => {
    state.stored = [freeEntry('2026-11-20')];
    state.saved = [freeEntry('2026-11-20')];
    expect((await getBriefings()).briefings[0]).not.toHaveProperty('savedCopy');
  });

  it('keeps a newer checked copy visible when the store answers before catch-up', async () => {
    state.stored = [freeEntry('2026-11-19')];
    state.saved = [freeEntry('2026-11-20'), freeEntry('2026-11-19')];
    const { briefings } = await getBriefings();
    expect(briefings.map((b) => b.date)).toEqual(['2026-11-20', '2026-11-19']);
    expect(briefings[0]).toMatchObject({ savedCopy: true, generatedAt: '2026-11-20T09:40:00.000Z' });
    expect(briefings[1]).not.toHaveProperty('savedCopy');
    expect(await readLatestBriefing()).toMatchObject({ status: 'stored', briefing: { date: '2026-11-20', savedCopy: true } });
    state.stored.unshift(freeEntry('2026-11-20'));
    expect((await getBriefings()).briefings[0]).not.toHaveProperty('savedCopy');
  });

  it('keeps the shared edition when the saved copy is misdated, from the future or unreadable', async () => {
    state.stored = [freeEntry('2026-11-19')];
    for (const saved of [
      { ...freeEntry('2026-11-18'), date: '2026-11-20' },
      { ...freeEntry('2026-11-20'), publishedAt: '2026-11-21T09:40:00Z' },
      { ...freeEntry('2026-11-20'), publishedAt: 'unknown' },
      freeEntry('2026-11-21'),
    ]) {
      state.saved = [saved];
      expect((await getBriefings()).briefings.map((b) => b.date)).toEqual(['2026-11-19']);
    }
  });

  it('caps the merged list', async () => {
    state.stored = ['2026-11-19', '2026-11-18', '2026-11-17'].map(freeEntry);
    expect((await getBriefings(2)).briefings).toHaveLength(2);
  });
});

describe('the briefing on Solo, which has no database', () => {
  const main = (editions: Array<[date: string, saved: boolean]>, silent = false) => ({
    ok: true,
    silent,
    editions: editions.map(([date, saved]) => toPublicEdition({ stored: freeEntry(date), saved })),
  });
  const answers = (body: unknown, status = 200) => {
    const asked = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', asked);
    return asked;
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'));
    resetEditionsForTests();
    Object.assign(state, { rows: null, storeOn: true, storeFails: true, stored: [], saved: 'unreadable', host: 'solo.lyra.vivacityai.com.au' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    state.host = 'lyra.vivacityai.com.au';
  });

  it('with the store away, shows the edition main published, under its own date', async () => {
    const asked = answers(main([['2026-11-20', true], ['2026-11-19', false]], true));
    expect(await readLatestBriefing()).toMatchObject({ status: 'stored', briefing: { date: '2026-11-20', savedCopy: true, generatedAt: '2026-11-20T09:40:00.000Z' } });
    const { briefings, failed } = await getBriefings();
    expect(briefings.map((b) => [b.date, b.items[0]!.headline])).toEqual([['2026-11-20', 'Free 2026-11-20'], ['2026-11-19', 'Free 2026-11-19']]);
    expect(briefings[1]).not.toHaveProperty('savedCopy');
    // Main could not look everywhere either, so a newer one may be missing.
    expect(failed).toBe(true);
    // One ask serves both pages, and it carries nothing about the reader.
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked).toHaveBeenCalledWith('https://lyra.vivacityai.com.au/api/updates/briefing/public', expect.objectContaining({ headers: { accept: 'application/json' } }));
  });

  it.each([
    ['main is down', () => vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }))],
    ['main could not look', () => answers({ ok: false, reason: 'unavailable' }, 503)],
    ['main answers with something else', () => answers({ ok: true, editions: 'soon' })],
    ['main sends an edition from the future', () => answers(main([['2026-11-21', false]]))],
  ])('says it could not load when %s', async (_, arrange) => {
    arrange();
    expect(await readLatestBriefing()).toEqual({ status: 'failed' });
  });

  it('asks a main that failed again after two minutes, not on every page', async () => {
    const down = answers({ ok: false }, 503);
    await readLatestBriefing();
    await readLatestBriefing();
    expect(down).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-11-20T10:02:01Z'));
    answers(main([['2026-11-20', false]]));
    expect(await readLatestBriefing()).toMatchObject({ status: 'stored', briefing: { date: '2026-11-20' } });
  });

  it("does not ask main when its own store has tonight's, and keeps its older ones when main has a newer", async () => {
    state.storeFails = false;
    state.stored = [freeEntry('2026-11-20')];
    const asked = answers(main([['2026-11-20', false]]));
    await getBriefings();
    expect(asked).not.toHaveBeenCalled();
    state.stored = [freeEntry('2026-11-19')];
    expect((await getBriefings()).briefings.map((b) => b.date)).toEqual(['2026-11-20', '2026-11-19']);
  });

  it('main and a local copy never ask main', async () => {
    const asked = answers(main([['2026-11-20', false]]));
    for (const host of ['lyra.vivacityai.com.au', 'localhost:3000']) {
      state.host = host;
      expect(await readLatestBriefing()).toEqual({ status: 'failed' });
    }
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('bookFor', () => {
  const holding = (symbol: string) => ({ symbol }) as never;
  it("orders by an account's own book, by the device's with no account, and never by a demo sample", () => {
    expect(bookFor({ mode: 'supabase', portfolio: [holding('nvda'), holding('AMD')], watchlist: [holding('NVDA'), holding('TSLA')] })).toEqual({ mode: 'account', symbols: ['NVDA', 'AMD', 'TSLA'] });
    expect(bookFor({ mode: 'solo', portfolio: [], watchlist: [] })).toEqual({ mode: 'device' });
    expect(bookFor({ mode: 'demo', portfolio: [holding('NVDA')], watchlist: [] })).toEqual({ mode: 'none' });
  });
});
