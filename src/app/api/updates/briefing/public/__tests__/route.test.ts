/**
 * GET /api/updates/briefing/public: the published evening briefing, for Solo. Only the fields the page draws are in it,
 * a source that did not answer is never "none published", and a deploy with no database serves nothing.
 */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublishedEditions } from '@/lib/briefing-public';

const state = vi.hoisted(() => ({ allowed: true, reads: 0, held: { editions: [], silent: false } as PublishedEditions, env: {} as Record<string, string | undefined> }));

vi.mock('@/lib/ratelimit', () => ({ rateLimitShared: async () => ({ allowed: state.allowed, remaining: 0, retryAfterSec: 42 }) }));
vi.mock('@/lib/env', () => ({ env: state.env }));
vi.mock('@/lib/briefing-live', () => ({ publishedEditions: async () => ((state.reads += 1), state.held) }));

import { GET } from '../route';

const get = () => GET(new NextRequest('http://localhost/api/updates/briefing/public', { headers: { 'x-forwarded-for': '203.0.113.9' } }));

const item = { headline: 'Constellation', what_happened: 'A deal.', why_it_matters: 'Power.', risks: 'Approvals.', theme: 'nuclear-uranium', desk: 'news', ticker: 'CEG' };
const edition = {
  saved: true,
  stored: {
    kind: 'briefing' as const,
    date: '2026-12-30',
    publishedAt: '2026-12-30T09:40:00.000Z',
    payload: {
      date: '2026-12-30',
      items: [{ ...item, page_text: 'whole page', sources: [{ label: 'Wire', url: 'https://example.com/a', checked_by: 'x' }] }],
      model: 'gemma',
      fetches: 9,
      candidates: 40,
      feeds: 12,
      cost_usd: 0,
      fun_fact: null,
    },
  },
};

beforeEach(() => {
  Object.assign(state, { allowed: true, reads: 0, held: { editions: [edition], silent: true } });
  Object.assign(state.env, { NEXT_PUBLIC_SUPABASE_URL: 'https://db.example', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' });
});

describe('GET /api/updates/briefing/public', () => {
  it('serves what the page draws and nothing else that was stored', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, s-maxage=300, stale-while-revalidate=600');
    expect(await response.json()).toEqual({
      ok: true,
      silent: true,
      editions: [
        {
          date: '2026-12-30',
          publishedAt: '2026-12-30T09:40:00.000Z',
          saved: true,
          payload: { date: '2026-12-30', model: 'gemma', fetches: 9, items: [{ ...item, sources: [{ label: 'Wire', url: 'https://example.com/a' }] }], fun_fact: null },
        },
      ],
    });
  });

  it('nothing found with a source silent is a failure; nothing published is an empty list', async () => {
    state.held = { editions: [], silent: true };
    const failed = await get();
    expect([failed.status, failed.headers.get('Cache-Control')]).toEqual([503, 'no-store']);
    state.held = { editions: [], silent: false };
    expect(await (await get()).json()).toEqual({ ok: true, silent: false, editions: [] });
  });

  it('reads nothing for a caller over the limit, or on a deploy with no database', async () => {
    state.allowed = false;
    expect((await get()).status).toBe(429);
    state.allowed = true;
    state.env.NEXT_PUBLIC_SUPABASE_URL = undefined;
    expect((await get()).status).toBe(404);
    expect(state.reads).toBe(0);
  });
});
