/**
 * GET /api/updates/briefing with the shared store away. On 25 Dec 2026 it answered 500, so the writer
 * stopped before it opened a page. It now answers from the database's evenings and says `savedOnly`, so
 * the writer knows the repeat check cannot see further back. Pins that a database that cannot say is
 * still an error, never "not published", and that a store that answers is never replaced by the database.
 */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredBriefing } from '@/lib/updates/store';

const fakes = vi.hoisted(() => ({
  away: true,
  store: new Map<string, StoredBriefing>(),
  saved: new Map<string, StoredBriefing>() as Map<string, StoredBriefing> | 'unreadable',
  askedDatabase: 0,
}));

const newest = (from: Map<string, StoredBriefing>) => [...from.values()].sort((a, b) => (a.date < b.date ? 1 : -1));

vi.mock('@/lib/ratelimit', () => ({ rateLimitShared: async () => ({ allowed: true, remaining: 29, retryAfterSec: 0 }) }));
vi.mock('@/lib/updates/store', async () => {
  const actual = await vi.importActual<typeof import('@/lib/updates/store')>('@/lib/updates/store');
  const answering = () => {
    if (fakes.away) throw new Error('upstash 429');
  };
  return {
    ...actual,
    updatesAvailable: () => true,
    listBriefingDates: async () => (answering(), newest(fakes.store).map((entry) => entry.date)),
    loadBriefing: async (date: string) => (answering(), fakes.store.get(date) ?? null),
    loadRecentBriefings: async (limit: number) => (answering(), newest(fakes.store).slice(0, limit)),
  };
});
vi.mock('@/lib/updates/saved-briefing', () => ({
  loadBriefingCopy: async (date: string) => (fakes.askedDatabase++, fakes.saved === 'unreadable' ? fakes.saved : (fakes.saved.get(date) ?? null)),
  loadBriefingCopies: async (limit: number) => (fakes.askedDatabase++, fakes.saved === 'unreadable' ? fakes.saved : newest(fakes.saved).slice(0, limit)),
  // The real one is held in saved-briefing.test.ts: here, the store lists what it was given back.
  putBack: async (dates: string[]) => {
    for (const entry of fakes.saved === 'unreadable' ? [] : fakes.saved.values()) if (!dates.includes(entry.date)) fakes.store.set(entry.date, entry);
    return newest(fakes.store).map((entry) => entry.date);
  },
}));

import { GET } from '../route';

const briefing = (date: string, url: string): StoredBriefing => ({ kind: 'briefing', date, publishedAt: `${date}T09:40:00.000Z`, payload: { date, items: [{ headline: `Story of ${date}`, sources: [{ label: 'Wire', url }] }] } });

async function get(date: string): Promise<Record<string, unknown>> {
  const response = await GET(new NextRequest(`http://localhost/api/updates/briefing?date=${date}`, { headers: { 'x-forwarded-for': '203.0.113.9' } }));
  return { status: response.status, ...((await response.json()) as Record<string, unknown>) };
}

describe('GET /api/updates/briefing with the shared store away', () => {
  beforeEach(() => {
    fakes.away = true;
    fakes.store.clear();
    fakes.saved = new Map();
    fakes.askedDatabase = 0;
  });

  it('says the evening is still owed, from the database, and that this is all it could look at', async () => {
    expect(await get('2026-12-29')).toEqual({ status: 200, ok: true, date: '2026-12-29', published: false, latest: null, covered: [], headlines: [], savedOnly: true });
  });

  it('says the evening is published when the database holds it, so the later firing writes no second one', async () => {
    fakes.saved = new Map([['2026-12-29', briefing('2026-12-29', 'https://a.example/1')]]);
    expect(await get('2026-12-29')).toMatchObject({ status: 200, published: true, savedOnly: true });
  });

  it("gives the repeat check what the database's evenings of the last week cited", async () => {
    fakes.saved = new Map([briefing('2026-12-29', 'https://a.example/1'), briefing('2026-12-18', 'https://old.example/1')].map((entry) => [entry.date, entry]));
    expect(await get('2026-12-30')).toMatchObject({ published: false, latest: '2026-12-29', covered: ['https://a.example/1'], headlines: ['Story of 2026-12-29 (2026-12-29)'], savedOnly: true });
  });

  it('is an error, never "not published", when the database cannot say either', async () => {
    fakes.saved = 'unreadable';
    expect(await get('2026-12-29')).toEqual({ status: 500, ok: false, reason: 'error' });
  });

  it('once the store answers again: counts the evenings put back, and does not say savedOnly', async () => {
    fakes.away = false;
    fakes.store.set('2026-12-24', briefing('2026-12-24', 'https://store.example/1'));
    fakes.saved = new Map([['2026-12-29', briefing('2026-12-29', 'https://a.example/1')]]);
    const result = await get('2026-12-30');
    expect(result).toMatchObject({ status: 200, published: false, latest: '2026-12-29', covered: ['https://a.example/1', 'https://store.example/1'] });
    expect(result).not.toHaveProperty('savedOnly');
    expect(fakes.askedDatabase).toBe(0);
  });
});
