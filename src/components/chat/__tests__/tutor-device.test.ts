// @vitest-environment jsdom
/** The tutor on a portfolio kept on this device: worked out in the browser, with no holding sent. Every one here is made up. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answerAsTutor } from '@/components/chat/tutor-ask';
import { demoDashboardData } from '@/lib/demo-data';
import { addLocalHolding } from '@/lib/local-portfolio';
import { saveOnboardingSummary } from '@/lib/onboarding-summary';
import type { PortfolioHolding } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const mocks = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/lib/use-solo-quotes', () => ({ readHoldings: async () => ({ rows: mocks.rows, quotes: {} }) }));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: async () => ({ audPerUsd: 1.6, rateSession: '2026-12-24', indices: { USD: null, AUD: null } }) }));

const row = (symbol: string, quantity: number, price: number, currency: string): PortfolioHolding => ({
  ...demoDashboardData.portfolio[0]!, id: null, symbol, quantity, averagePrice: 10, currentPrice: price, marketValue: quantity * price, currency, splitCheck: undefined, splitUnclear: undefined,
});
const fetched = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ok: true, trial: null, why: ['Nothing new worth a look today.'] }));

beforeEach(() => {
  installMemoryStorage();
  mocks.rows = [row('QZXW', 10, 100, 'USD'), row('JVK.AX', 50, 45, 'AUD')];
  fetched.mockClear();
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const reader = { cards: [], onDevice: true, visitor: false };

it('works a lesson out here, on both currencies at one rate', async () => {
  saveOnboardingSummary({ onboarded: true, tradedBefore: 'yes', portfolioCount: 2, watchlistCount: 0, capital: { baseCurrency: 'AUD' } });
  const reply = await answerAsTutor({ kind: 'explain', about: '' }, reader);
  if (reply?.tutor?.kind !== 'explain') throw new Error('no card');
  // US$1,000 at 1.6 is A$1,600, so the Australian holding is the biggest in either currency.
  expect(reply.tutor.book.parts.map(({ symbol }) => symbol)).toEqual(['JVK.AX', 'QZXW']);
  expect(reply.tutor.book.notes[0]).toContain('converted at 1.6000 AUD per USD (24 Dec)');
  expect(reply.tutor).toMatchObject({ words: 'your biggest holding', loss: 113, book: { currency: 'AUD' } });
  expect(fetched).not.toHaveBeenCalled();
});

it('sends tickers alone for an idea, and nothing at all when a company is named', async () => {
  addLocalHolding({ symbol: 'QZXW', quantity: 10, averageBuyPrice: 90 });
  await answerAsTutor({ kind: 'trial', name: '' }, reader);
  expect(JSON.parse(String(fetched.mock.calls[0]![1]!.body))).toEqual({ ask: 'trial', sent: ['QZXW'] });
  await answerAsTutor({ kind: 'trial', name: 'JVKQ' }, reader);
  expect(JSON.parse(String(fetched.mock.calls[1]![1]!.body))).toEqual({ ask: 'trial', name: 'JVKQ' });
});

it('leaves "this" to Ask when no answer came before it', async () => {
  expect(await answerAsTutor({ kind: 'quiz', about: '', last: 'same' }, reader)).toBeNull();
  expect(await answerAsTutor({ kind: 'quiz', about: '', last: 'next' }, reader)).toBeNull();
  expect(await answerAsTutor({ kind: 'trial', name: '', last: 'same' }, reader)).toBeNull();
  expect(fetched).not.toHaveBeenCalled();
});
