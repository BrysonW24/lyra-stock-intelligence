// @vitest-environment jsdom
/** A scan's saved insider read past 14 days: SEC is asked first, and the old read is only shown with its own day. Made-up trades. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rows: vi.fn(), sec: vi.fn(), kept: vi.fn() }));
vi.mock('@/lib/supabase/server', () => {
  const query = { select: () => query, eq: () => query, order: () => query, limit: () => mocks.rows() };
  return { createSupabaseServerClient: async () => ({ from: () => query }) };
});
vi.mock('@/lib/sec/form4', () => ({ readForm4FromSec: mocks.sec, keptForm4Read: mocks.kept }));

import { InsiderFilingsPanel } from '@/components/tickers/InsiderFilingsPanel';
import { insiderLine } from '@/lib/ticker-more';
import { getInsiderFilings, getInsiderFilingsKept } from '../insider-filings';

const NOW = new Date('2026-12-31T02:00:00Z');
const filing = (side: 'buy' | 'sell', filed: string) => ({
  filed, url: `https://www.sec.gov/Archives/edgar/data/77/1/${side}.xml`, read_at: null, transactions: [{ date: filed, side, shares: 100, price_usd: 10, value_usd: 1000 }],
});
const savedDaysAgo = (days: number, notRead = 0) => mocks.rows.mockResolvedValue({
  data: [{ predicted_at: new Date(NOW.getTime() - days * 86_400_000).toISOString(), payload: { insider_filings: [filing('sell', '2026-11-10')], insider_filings_not_read: notRead } }], error: null,
});
const SEC = { status: 'available', readAt: '2026-12-31T01:00:00Z', filings: [filing('buy', '2026-12-20')], notRead: 0 };

beforeEach(() => {
  mocks.rows.mockReset();
  mocks.sec.mockReset();
  mocks.kept.mockReset();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('40 days old, and SEC answers: SEC\'s trades are shown, and nothing of the old read', async () => {
  savedDaysAgo(40);
  mocks.sec.mockResolvedValue(SEC);
  const read = await getInsiderFilings('TEST');
  expect(read).toMatchObject({ origin: 'sec', predictedAt: SEC.readAt, filings: SEC.filings });
  expect(read).not.toHaveProperty('old');
  render(<InsiderFilingsPanel read={read} />);
  expect(screen.getByText('1 purchase in 90 days')).toBeTruthy();
  expect(screen.queryByText(/no newer read/)).toBeNull();
});

it.each([
  ['does not answer', () => mocks.sec.mockResolvedValue({ status: 'unavailable' })],
  ['breaks off', () => mocks.sec.mockRejectedValue(new Error('no answer'))],
  ['no longer lists the company', () => mocks.sec.mockResolvedValue({ status: 'not-us' })],
])('40 days old, and SEC %s: the old trades are shown with the day they were read', async (_, answer) => {
  savedDaysAgo(40);
  answer();
  const read = await getInsiderFilings('TEST');
  expect(read).toMatchObject({ origin: 'scan', old: true });
  render(<InsiderFilingsPanel read={read} />);
  expect(screen.getByText('1 sale in the 90 days to 21 Nov 2026')).toBeTruthy();
  expect(screen.getByText('Lyra has no newer read from the SEC.')).toBeTruthy();
  expect(screen.queryByText('1 sale in 90 days')).toBeNull();
});

it('shows no trades for a ticker SEC ties to no single company, whatever was saved', async () => {
  savedDaysAgo(40);
  mocks.sec.mockResolvedValue({ status: 'unclear' });
  expect(await getInsiderFilings('TEST')).toEqual({ status: 'unclear' });
});

it('asks SEC only once the saved read is past 14 days', async () => {
  mocks.sec.mockResolvedValue(SEC);
  savedDaysAgo(14);
  expect(await getInsiderFilings('TEST')).toMatchObject({ origin: 'scan' });
  expect(mocks.sec).not.toHaveBeenCalled();
  savedDaysAgo(15);
  expect(await getInsiderFilings('TEST')).toMatchObject({ origin: 'sec' });
});

it('the closed row takes SEC\'s last kept read over an old scan, never asks SEC, and dates the old one', async () => {
  savedDaysAgo(40);
  mocks.kept.mockResolvedValue(SEC);
  expect(insiderLine(await getInsiderFilingsKept('TEST'), { dated: true })).toBe('1 purchase in the 90 days to 31 Dec 2026');
  mocks.kept.mockResolvedValue(null);
  expect(insiderLine(await getInsiderFilingsKept('TEST'), { dated: true })).toBe('1 sale in the 90 days to 21 Nov 2026');
  expect(mocks.sec).not.toHaveBeenCalled();
});
