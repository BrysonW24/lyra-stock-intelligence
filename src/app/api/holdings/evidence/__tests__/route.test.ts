/** The public lookup behind a check-in's evidence: one ticker in, facts out, and a source that failed is named. */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const from = vi.hoisted(() => ({ quarters: vi.fn(), company: vi.fn(), insiders: vi.fn(), contracts: vi.fn(), closes: vi.fn(), allowed: true }));
vi.mock('@/lib/ratelimit', () => ({ rateLimitShared: async () => ({ allowed: from.allowed, remaining: 1, retryAfterSec: 0 }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({}) }));
vi.mock('@/lib/retired-symbols', () => ({ isRetired: async (symbol: string) => symbol === 'GONE' }));
vi.mock('@/lib/sec/read', () => ({ readQuarters: from.quarters, readSecCompany: from.company }));
vi.mock('@/lib/emerging-winner/insider-filings', () => ({ getInsiderFilingsKept: from.insiders }));
vi.mock('@/lib/ingestion/new-contracts', () => ({ readNewContracts: from.contracts }));
vi.mock('@/lib/market/daily-closes', () => ({ readDailyCloses: from.closes }));

import { POST } from '../route';

const ask = (body: unknown) => POST(new NextRequest('http://localhost/api/holdings/evidence', { method: 'POST', body: JSON.stringify(body) }));
const DATES = Array.from({ length: 60 }, (_, place) => new Date(Date.parse('2026-10-24') + place * 86_400_000).toISOString().slice(0, 10));
const line = { dates: DATES, closes: DATES.map((_, place) => (place === 59 ? 120 : 100)), lastDayFinished: true };

beforeEach(() => {
  from.allowed = true;
  from.quarters.mockReset().mockResolvedValue({ quarters: null, answered: true });
  from.company.mockReset().mockResolvedValue({ symbol: 'NWR', name: 'Northwind', state: 'none' });
  from.insiders.mockReset().mockResolvedValue({ status: 'available', filings: [], predictedAt: new Date().toISOString() });
  from.contracts.mockReset().mockResolvedValue({ status: 'ok', contracts: [], coverage: '', coverageShort: '' });
  from.closes.mockReset().mockResolvedValue(line);
});

describe('evidence on one company', () => {
  it('answers with the facts and nothing left unread, and is not kept on the way', async () => {
    const reply = await ask({ symbols: ['nwr'] });
    expect(reply.headers.get('cache-control')).toBe('private, no-store');
    const read = await reply.json();
    expect(read).toMatchObject({ ok: true, notRead: [], usFilings: true });
    expect(read.facts.map((fact: { side: string; fact: string }) => `${fact.side}: ${fact.fact}`)).toEqual(['for: Price 20% above its 50-day average']);
  });

  it('names each source that failed, and keeps what the others gave', async () => {
    from.quarters.mockRejectedValue(new Error('down'));
    from.company.mockRejectedValue(new Error('down'));
    from.insiders.mockResolvedValue(null);
    from.contracts.mockResolvedValue({ status: 'unavailable' });
    const read = await (await ask({ symbols: ['NWR'] })).json();
    expect(read.notRead).toEqual(['company accounts', 'insider trades', 'government contracts']);
    expect(read.facts).toHaveLength(1);
  });

  it('is a failure when nothing could be read, never "no evidence"', async () => {
    from.quarters.mockRejectedValue(new Error('down'));
    from.company.mockRejectedValue(new Error('down'));
    from.insiders.mockResolvedValue({ status: 'unavailable' });
    from.contracts.mockResolvedValue({ status: 'unavailable' });
    from.closes.mockResolvedValue(null);
    expect((await ask({ symbols: ['NWR'] })).status).toBe(503);
  });

  it('asks no US record about a company listed elsewhere, and says so', async () => {
    const read = await (await ask({ symbols: ['NWR.AX'] })).json();
    expect(read).toMatchObject({ ok: true, usFilings: false, notRead: [] });
    for (const source of [from.quarters, from.company, from.insiders, from.contracts]) expect(source).not.toHaveBeenCalled();
  });

  it('takes one ticker and nothing else', async () => {
    for (const body of [{}, null, { symbols: [] }, { symbols: ['../etc'] }, { symbols: ['NWR', 'OAK'] }]) expect((await ask(body)).status).toBe(400);
    expect((await ask({ symbols: ['GONE'] })).status).toBe(404);
    expect(from.closes).not.toHaveBeenCalled();
    from.allowed = false;
    expect((await ask({ symbols: ['NWR'] })).status).toBe(429);
  });
});
