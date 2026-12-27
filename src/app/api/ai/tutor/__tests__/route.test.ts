/** The tutor's one route: whose holdings it reads, and which company it will fill a pretend trade in for. */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import type { DashboardData, PortfolioHolding, SignalRow } from '@/types/scanner';

const mocks = vi.hoisted(() => ({ authenticated: true, data: null as unknown, readAskIdeas: vi.fn(), newIdeaReply: vi.fn(), nothingNewReply: vi.fn() }));
vi.mock('@/lib/api/ai-guard', () => ({
  guardAiRoute: async (request: NextRequest) => ({ ok: true, body: await request.json(), authenticated: mocks.authenticated, aiIncluded: false, identity: 'ip:test' }),
}));
vi.mock('@/lib/data', () => ({
  getDashboardData: async () => {
    if (!mocks.data) throw new Error('down');
    return mocks.data;
  },
}));
vi.mock('@/lib/ai/idea-live', () => ({ readAskIdeas: mocks.readAskIdeas }));
vi.mock('@/lib/ai/idea-answer', () => ({ newIdeaReply: mocks.newIdeaReply, nothingNewReply: mocks.nothingNewReply }));

import { POST } from '@/app/api/ai/tutor/route';

const scan = (symbol: string, companyName: string, more: Partial<SignalRow> = {}): SignalRow => ({
  ...demoDashboardData.signals[0]!, symbol, companyName, sample: undefined, score: 71, close: 388, priceDay: '2026-12-24', lastUpdated: '2026-12-24T21:00:00Z', lifecycleState: 'unchanged', ...more,
});
const held: PortfolioHolding = {
  ...demoDashboardData.portfolio[0]!, id: 'one', symbol: 'QZXW', quantity: 10, averagePrice: 50, currentPrice: 100, marketValue: 1000, currency: 'USD', splitCheck: undefined, splitUnclear: undefined,
};
const account = (more: Partial<DashboardData> = {}): DashboardData => ({
  ...demoDashboardData, mode: 'supabase', signals: [scan('QZXW', 'Quozwick'), scan('JVKQ', 'Javlok Quarries')], portfolio: [held], watchlist: [], baseCurrency: 'USD', fx: null, ...more,
});

const ask = async (body: unknown) => {
  const response = await POST(new NextRequest('http://localhost/api/ai/tutor', { method: 'POST', body: JSON.stringify(body) }));
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

beforeEach(() => {
  // Saturday in Sydney: the last session that finished in New York is Thursday's.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-26T02:00:00Z'));
  mocks.authenticated = true;
  mocks.data = account();
  mocks.readAskIdeas.mockReset().mockResolvedValue({ state: 'ready', picks: [] });
  mocks.newIdeaReply.mockReset().mockResolvedValue(null);
  mocks.nothingNewReply.mockReset().mockReturnValue({ text: 'Nothing new worth a look today.\nLyra checked 40 companies.', suggestions: [], link: { label: 'Open radar', href: '/radar' } });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('what the reader holds', () => {
  it('is read for the account that asks', async () => {
    const { body } = await ask({ ask: 'book' });
    expect(body.book).toMatchObject({ held: 1, currency: 'USD', parts: [{ symbol: 'QZXW', value: 1000, share: 100 }] });
  });

  it('is nothing for someone with no account, or looking around the example', async () => {
    mocks.authenticated = false;
    expect(await ask({ ask: 'book' })).toEqual({ status: 200, body: { ok: true, book: null } });
    mocks.authenticated = true;
    mocks.data = account({ lookAround: true });
    expect((await ask({ ask: 'book' })).body.book).toBeNull();
    mocks.data = { ...account(), mode: 'demo' };
    expect((await ask({ ask: 'book' })).body.book).toBeNull();
  });

  it('is told as not read when it could not be, never as none held', async () => {
    for (const data of [null, account({ unavailable: true, portfolio: [] })]) {
      mocks.data = data;
      expect(await ask({ ask: 'book' })).toEqual({ status: 503, body: { ok: false, reason: 'unavailable' } });
    }
  });
});

describe('a pretend trade', () => {
  it('is 10 shares of the company named, at the last scan\'s price, by ticker or by name', async () => {
    for (const name of ['JVKQ', 'jvkq', 'Javlok Quarries']) {
      const { body } = await ask({ ask: 'trial', name });
      expect(body.trial, name).toEqual({ symbol: 'JVKQ', company: 'Javlok Quarries', shares: 10, price: 'US$388.00', total: 'US$3,880', from: 'Yahoo Finance, Thu 24 Dec' });
    }
    expect(mocks.readAskIdeas).not.toHaveBeenCalled();
  });

  it('is refused in the words the pretend trade itself uses, and for a name Lyra does not scan', async () => {
    mocks.data = account({ signals: [scan('JVKQ', 'Javlok Quarries', { priceDay: '2026-12-18', lastUpdated: '2026-12-18T21:00:00Z' }), scan('QZXW', 'Quozwick', { sample: true })] });
    expect((await ask({ ask: 'trial', name: 'JVKQ' })).body).toEqual({ ok: true, trial: null, why: ["The latest price Lyra has for this is from 18 Dec, so it can't be tried yet."] });
    expect((await ask({ ask: 'trial', name: 'QZXW' })).body).toMatchObject({ trial: null, why: ['Lyra has no price for QZXW right now.'] });
    expect((await ask({ ask: 'trial', name: 'a bakery' })).body).toMatchObject({ trial: null, why: ['Lyra could not match that to one company it scans.'] });
  });

  it("is today's idea when no company is named, by the names the account holds and watches", async () => {
    mocks.newIdeaReply.mockResolvedValue({ idea: { symbol: 'JVKQ' } });
    expect((await ask({ ask: 'trial', sent: ['ZZZZ'] })).body.trial).toMatchObject({ symbol: 'JVKQ', shares: 10 });
    expect(mocks.readAskIdeas).toHaveBeenCalledWith(true, ['QZXW'], expect.any(Date));
  });

  it('leaves out what someone with no account sent', async () => {
    mocks.authenticated = false;
    mocks.data = account({ lookAround: true, portfolio: [] });
    await ask({ ask: 'trial', sent: ['ZZZZ'] });
    expect(mocks.readAskIdeas).toHaveBeenCalledWith(false, ['ZZZZ'], expect.any(Date));
  });

  it('says why there is no idea today', async () => {
    expect((await ask({ ask: 'trial' })).body).toEqual({ ok: true, trial: null, why: ['Nothing new worth a look today.', 'Lyra checked 40 companies.'] });
    mocks.nothingNewReply.mockReturnValue(null);
    expect((await ask({ ask: 'trial' })).body.why).toEqual(["Lyra could not read today's idea just now."]);
  });
});

it('refuses anything else', async () => {
  for (const body of [{}, { ask: 'holdings' }, { ask: 'trial', name: 'x'.repeat(200) }]) expect((await ask(body)).status).toBe(400);
});
