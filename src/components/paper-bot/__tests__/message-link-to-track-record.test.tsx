// @vitest-environment jsdom
/**
 * "Try it with pretend money" in the evening goal message, followed to its end: the message's own link, the form it
 * opens, the real order address and its save, and what Track Record then reads. The account is held in memory, and
 * the scan, the AI's reading and the sign-in are stood in for. The trade used to be saved with no idea beside it,
 * so Track Record never listed it.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ signedIn: true, trades: [] as Array<Record<string, unknown>>, ideas: [] as Array<Record<string, unknown>> }));
const READER = 'message-reader';

/** One reader's account: the one-step save keeps a trade and, when it is given one, its idea (migration 134). */
function client() {
  return {
    auth: { getUser: async () => ({ data: { user: db.signedIn ? { id: READER } : null }, error: null }) },
    from: (table: string) => {
      let update: Row | null = null;
      let one = false;
      // Migration 178 is not applied here, so the buy is filled at once and Track Record has it to read.
      let missing = false;
      const settle = () => {
        if (table === 'paper_trade_ideas' && update) for (const idea of db.ideas) Object.assign(idea, update);
        if (table === 'paper_trade_ideas') return db.ideas.map((idea) => ({ ...idea, paper_trades: joined(db.trades.find((trade) => trade.id === idea.paper_trade_id)!) }));
        return table === 'paper_accounts' ? [{ id: 'acct', starting_cash: 5000, currency: 'USD' }] : [];
      };
      const query = {
        select: (columns = '') => ((missing = table === 'paper_orders' && columns === 'placed'), query),
        insert: () => query, upsert: () => query, delete: () => query,
        update: (given: Row) => ((update = given), query),
        eq: () => query, is: () => query, in: () => query, not: () => query, gte: () => query, lte: () => query, order: () => query, limit: () => query, range: () => query,
        maybeSingle: () => ((one = true), query),
        single: () => ((one = true), query),
        then: (done: (value: unknown) => unknown) => Promise.resolve(missing ? { data: null, error: { code: '42703' } } : { data: one ? settle()[0] ?? null : settle(), error: null }).then(done),
      };
      return query;
    },
    rpc: async (_name: string, args: Row) => {
      const id = `trade-${db.trades.length + 1}`;
      db.trades.push({ id, ...args });
      const idea = args.p_idea as Row | undefined;
      if (idea) db.ideas.push({ paper_trade_id: id, symbol: args.p_symbol, bought_at: new Date().toISOString(), ...idea });
      return { data: [{ saved_trade_id: id, already_saved: false }], error: null };
    },
  };
}
/** The trade beside an idea, with the parts of its saved reading that Track Record asks for. */
const joined = (trade: Row) => {
  const reading = trade.p_signal as Row;
  return { quantity: trade.p_quantity, entry_price: trade.p_fill_price, price_day: reading.priceDay, reasons: reading.reasons, opened_from: reading.openedFrom, exit_time: null, exit_price: null };
};

vi.mock('@/lib/supabase/server', () => ({
  getSessionUser: async () => (db.signedIn ? { id: READER } : null),
  createSupabaseServerClient: async () => client(),
  createSupabaseServiceClient: () => client(),
}));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ ...demoDashboardData, signals: SCAN }) }));
vi.mock('@/lib/world/fetch', async (original) => ({ ...(await original<object>()), fetchDailyBars: async () => ({ closes: [500], times: [Date.parse('2026-12-23T21:00:00Z') / 1000], timezone: 'America/New_York', period: null }) }));
vi.mock('@/lib/api/ai-guard', () => ({ guardAiRoute: async (request: Request) => ({ ok: true, body: await request.json(), authenticated: db.signedIn, identity: db.signedIn ? READER : 'ip:visitor' }) }));
vi.mock('@/lib/ai/credentials', () => ({ resolveAiCredentials: () => ({ provider: 'anthropic', apiKey: 'k', model: 'm' }) }));
vi.mock('@/lib/ai/run-agent', async (original) => ({ ...(await original<object>()), runTradeReadiness: async () => ({ ok: true, evidenceIds: [], result: { readiness: 'paper_trade_eligible', reasons: ['A made-up reading.'], citations: [] } }) }));
vi.mock('@/lib/trading/practice-evidence', () => ({ readPracticeEvidence: async () => null }));
vi.mock('@/lib/notifications/dispatch', () => ({ dispatchNotificationEvent: async () => {} }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/lib/account', () => ({ loadAi: () => ({ provider: 'anthropic', apiKey: 'k' }) }));
vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: () => [] }));
vi.mock('@/lib/request-quote', () => ({ requestTickerLookup: async (symbol: string) => Response.json({ valid: true, symbol, name: symbol, currency: 'USD', price: SCAN.find((row) => row.symbol === symbol)?.close ?? 20 }) }));

import { NextRequest } from 'next/server';
import { POST } from '@/app/api/trading/paper-bot/route';
import { composeGoalNote } from '@/lib/circle/goal-note';
import { paperBotHref, readPaperBotStart } from '@/lib/trading/paper-bot-link';
import { practiceFormStart } from '@/lib/trading/practice-form';
import { readPretendTrade, readPretendTrades } from '@/lib/trading/pretend-trades';
import { PaperBotView } from '../PaperBotView';

const [FIRST, SECOND] = demoDashboardData.signals.filter((row) => !row.symbol.includes('.') && row.close > 0);
/** US$640 a share, so ten cost more than the US$5,000 account holds. The prices are Wednesday's close. */
const SCAN = [FIRST, SECOND].map((row) => ({ ...row, close: 640, score: 74, sample: false, lastUpdated: '2026-12-23T21:00:00.000Z' }));
const NAME = FIRST.symbol;
/** Each test runs a minute after the one before: an order is known by its company and the moment it was made, so the same moment would be the same order. */
let now = new Date('2026-12-24T09:00:00Z');

beforeEach(() => {
  Object.assign(db, { signedIn: true, trades: [], ideas: [] });
  now = new Date(now.getTime() + 60_000);
  vi.useFakeTimers({ toFake: ['Date'], now });
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://accounts.example');
  vi.stubEnv('PAPER_BOT_INTENT_SECRET', 'message-link-test');
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/trading/paper-bot') return POST(new NextRequest(`https://lyra.test${url}`, { method: 'POST', body: String(init?.body) }));
    if (url === '/api/trading/notifications') return Response.json({ flags: [], channels: [] });
    return new Response(null, { status: 404 });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** The button's address, built as the send builds it (api/circle/broadcast). */
function linkInTheMessage(): URL {
  const from = { source: 'Yahoo Finance', on: '2026-12-23' };
  const note = composeGoalNote({
    date: '2026-12-24', invited: false, past: [], shown: [],
    goal: { state: 'set', kind: 'amount', target: 250_000, currency: 'AUD', by: '2034-06-30', standing: { ...from, status: 'ahead', difference: 2_300, dayChange: 600 } },
    own: [{ symbol: 'QLGT', company: 'Quillgate', industry: 'Security software', held: true }],
    ideas: [{
      symbol: NAME, company: 'Harbourline Security', industry: 'Security software', price: { ...from, value: 640, change: 1.8 },
      reasons: [
        { kind: 'insiders', people: 3, usd: 2_600_000, since: '2026-12-09', source: 'SEC Form 4', on: '2026-12-21', key: 'https://sec.test/4' },
        { kind: 'revenue', pct: 14, quarterTo: '2026-10-31', source: 'SEC 10-Q', on: '2026-12-04', key: 'https://sec.test/10q' },
      ],
      risks: [{ kind: 'results', due: '2027-01-27', source: 'Company notice', on: '2026-12-23' }, { kind: 'run', pct: 11, days: 30, ...from }],
    }],
  }, 'https://lyra.test', (symbol) => (readPaperBotStart({ symbol }) ? paperBotHref(symbol) : null));
  expect(note?.button?.text).toBe('Try it with pretend money');
  return new URL(note!.button!.url);
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
/** Opens the form as the page does, from the address alone. */
async function follow(link = linkInTheMessage()) {
  expect(link.pathname).toBe('/paper-bot');
  const start = await practiceFormStart(Object.fromEntries(link.searchParams), SCAN);
  render(<PaperBotView start={start ?? undefined} />);
}
async function buy() {
  press('Review practice trade');
  await screen.findByRole('button', { name: 'Approve practice fill' });
  press('Approve practice fill');
  await screen.findByText('Practice trade filled');
}

it('puts the trade in Track Record, on shares that fit, with where it came from', async () => {
  await follow();
  expect(field('Ticker').value).toBe(NAME);
  expect(field('Shares').value).toBe('7');
  await buy();

  const read = await readPretendTrades(client() as unknown as SupabaseClient, READER, now);
  expect(read).toMatchObject({ state: 'ready', trades: [{ symbol: NAME, shares: 7, countedFrom: '2026-12-23', indexSymbol: 'QQQ' }], counts: { kept: 1 } });
  expect(await readPretendTrade(client() as unknown as SupabaseClient, READER, 'trade-1', now)).toMatchObject({ state: 'ready', cameFrom: 'message_link', fundPaid: 500 });
  // The database has no name of its own for a message's link yet, so the row keeps the one it allows.
  expect(db.ideas[0]).toMatchObject({ came_from: 'message', score_at_entry: 74 });
});

it("says Ask for a trade made from Ask's practice card, on the shares the card named", async () => {
  await follow(new URL(paperBotHref(NAME, 5, 'ask'), 'https://lyra.test'));
  expect(field('Shares').value).toBe('5');
  expect(screen.getByText('From Ask')).toBeTruthy();
  await buy();
  expect(db.ideas).toMatchObject([{ symbol: NAME, came_from: 'ask' }]);
  expect(await readPretendTrade(client() as unknown as SupabaseClient, READER, 'trade-1', now)).toMatchObject({ state: 'ready', cameFrom: 'ask' });
});

it("keeps another company typed over the message's as the reader's own idea", async () => {
  await follow();
  fireEvent.change(field('Ticker'), { target: { value: SECOND.symbol } });
  await buy();
  expect(db.ideas).toMatchObject([{ symbol: SECOND.symbol, came_from: 'own_idea' }]);
  expect(await readPretendTrade(client() as unknown as SupabaseClient, READER, 'trade-1', now)).toMatchObject({ cameFrom: 'own_idea' });
});

it('saves the price, its day and the score from the scan, whatever the browser sends', async () => {
  await follow();
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body?.action !== 'execute') return real(url, init);
    const intent = { ...body.intent, notionalValue: 7, signalSnapshot: { score: 99, priceDay: '2020-01-01', openedFrom: 'elsewhere' } };
    return real(url, { ...init, body: JSON.stringify({ ...body, intent }) });
  });
  await buy();
  expect(db.trades[0]).toMatchObject({ p_signal: { score: 74, priceDay: '2026-12-23', openedFrom: 'message_link' } });
  expect(Number(db.trades[0].p_fill_price)).toBeGreaterThanOrEqual(640);
});

it('still fills for the page alone when nobody is signed in, and keeps nothing', async () => {
  db.signedIn = false;
  await follow();
  await buy();
  expect(db.trades).toEqual([]);
  expect(db.ideas).toEqual([]);
});
