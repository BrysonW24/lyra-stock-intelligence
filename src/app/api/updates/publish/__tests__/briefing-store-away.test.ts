/**
 * POST /api/updates/publish, a briefing with the shared store away. It is checked in full as on any night
 * and kept in the database, which the pages read while the store is silent. Pins that a night the store
 * answers writes nothing to the database, that one evening still gets one briefing, and that a briefing
 * nobody could be shown is never called published.
 */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import vector from '../../../../../../contracts/updates/signature-vector.json';
import { SIGNATURE_HEADER, signatureHeader } from '@/lib/updates/publish-auth';
import type { StoredBriefing } from '@/lib/updates/store';

const DATE = '2026-12-29';

const fakes = vi.hoisted(() => ({
  /** 'away' refuses every command; 'saving' answers reads and refuses the save. */
  store: 'ok' as 'ok' | 'away' | 'saving',
  held: new Map<string, StoredBriefing>(),
  saved: new Map<string, StoredBriefing>(),
  database: 'ok' as 'ok' | 'unreadable' | 'refusing the save',
}));

vi.mock('@/lib/updates/store', async () => {
  const actual = await vi.importActual<typeof import('@/lib/updates/store')>('@/lib/updates/store');
  const save = async (briefing: StoredBriefing) => {
    if (fakes.store !== 'ok') throw new Error('upstash 429');
    fakes.held.set(briefing.date, briefing);
  };
  return {
    ...actual,
    updatesAvailable: () => true,
    loadBriefing: async (date: string) => {
      if (fakes.store === 'away') throw new Error('upstash 429');
      return fakes.held.get(date) ?? null;
    },
    saveBriefing: save,
    saveBriefingRehearsal: save,
  };
});
vi.mock('@/lib/updates/saved-briefing', () => ({
  loadBriefingCopy: async (date: string) => (fakes.database === 'unreadable' ? 'unreadable' : (fakes.saved.get(date) ?? null)),
  saveBriefingCopy: async (briefing: StoredBriefing) => {
    if (fakes.database !== 'ok') return false;
    fakes.saved.set(briefing.date, briefing);
    return true;
  },
}));

import { POST } from '../route';

const PAGE = [
  'Lumen Foundry raises $1.2 billion for photonic AI chips',
  '',
  'Lumen Foundry said on Tuesday it had raised $1.2 billion in a Series D round that values it at $9.8 billion.',
  'Its partner Nvidia (NASDAQ: NVDA) said it would buy chips from the second line.',
].join('\n');

const item = (overrides: Record<string, unknown> = {}) => ({
  headline: 'Lumen Foundry',
  lead: 'Lumen Foundry raises $1.2 billion for photonic AI chips.',
  theme: 'semiconductors',
  desk: 'venture',
  listed: false,
  exchange: '',
  ticker: '',
  what_happened: 'Lumen Foundry raised $1.2 billion in a Series D at a $9.8 billion valuation.',
  why_it_matters: 'Nvidia said it would buy chips from the second line.',
  risks: 'Its power claims rest on its own tests.',
  not_disclosed: 'Revenue and losses.',
  sources: [{ label: 'Lumen Foundry press release', url: 'https://lumen.example/news/series-d' }],
  lyra_symbols: ['NVDA'],
  catch_up: false,
  grounding: PAGE,
  ...overrides,
});

async function publish(overrides: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const raw = JSON.stringify({ kind: 'briefing', date: DATE, items: [item()], writer: { provider: 'local', model: 'gemma-4-e4b-qat' }, removed: 2, pagesOpened: 9, candidates: 14, feeds: 34, funFact: null, ...overrides });
  const headers = new Headers({ 'content-type': 'application/json', [SIGNATURE_HEADER]: signatureHeader(vector.secret, Math.floor(Date.now() / 1000), raw) });
  const response = await POST(new NextRequest('http://localhost/api/updates/publish', { method: 'POST', body: raw, headers }));
  return { status: response.status, ...((await response.json()) as Record<string, unknown>) };
}

const headlines = (briefing: StoredBriefing | undefined) => (briefing?.payload.items as Array<{ headline: string }> | undefined)?.map((entry) => entry.headline);

describe('POST /api/updates/publish, a briefing with the shared store away', () => {
  beforeEach(() => {
    vi.stubEnv('UPDATES_PUBLISH_SECRET', vector.secret);
    fakes.store = 'away';
    fakes.database = 'ok';
    fakes.held.clear();
    fakes.saved.clear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(['away', 'saving'] as const)('keeps it in the database and says so (the store %s)', async (state) => {
    fakes.store = state;
    expect(await publish()).toMatchObject({ status: 200, ok: true, date: DATE, items: 1, stored: true, savedOnly: true });
    expect(headlines(fakes.saved.get(DATE))).toEqual(['Lumen Foundry']);
  });

  it('checks every item as on any night: what fails is dropped, and with none left nothing is kept', async () => {
    const invented = item({ headline: 'Invented figure', what_happened: 'Lumen Foundry raised $1.5 billion.' });
    expect(await publish({ items: [item(), invented] })).toMatchObject({ items: 1, dropped: 1, savedOnly: true });
    expect(headlines(fakes.saved.get(DATE))).toEqual(['Lumen Foundry']);
    fakes.saved.clear();
    expect(await publish({ items: [invented] })).toMatchObject({ stored: false });
    expect(fakes.saved.size).toBe(0);
  });

  it('gives an evening one briefing: a second publish changes nothing unless it says replace', async () => {
    await publish();
    const first = fakes.saved.get(DATE);
    expect(await publish({ items: [item({ headline: 'Second' })] })).toMatchObject({ status: 200, already: true });
    expect(fakes.saved.get(DATE)).toBe(first);
    await publish({ items: [item({ headline: 'Second' })], replace: true });
    expect(headlines(fakes.saved.get(DATE))).toEqual(['Second']);
  });

  it.each(['unreadable', 'refusing the save'] as const)('is refused, never called published, when the database is %s', async (state) => {
    fakes.database = state;
    const result = await publish();
    expect(result.status).toBeGreaterThanOrEqual(500);
    expect(result.ok).toBe(false);
  });

  it('writes nothing to the database on a night the store answers, or for a rehearsal', async () => {
    fakes.store = 'ok';
    const result = await publish();
    expect(result).toMatchObject({ status: 200, stored: true });
    expect(result).not.toHaveProperty('savedOnly');
    expect(fakes.held.has(DATE)).toBe(true);
    fakes.store = 'away';
    expect((await publish({ rehearsal: true })).ok).toBe(false);
    expect(fakes.saved.size).toBe(0);
  });
});
