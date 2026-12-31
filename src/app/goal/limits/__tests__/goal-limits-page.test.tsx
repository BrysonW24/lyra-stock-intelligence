/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const at = vi.hoisted(() => ({ data: {} as Record<string, unknown>, saved: {} as Record<string, unknown>, money: null as unknown, given: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/goal/limits' }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/components/goal/YourLimits', () => ({ YourLimits: (props: unknown) => { at.given(props); return <p>The two limits</p>; } }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => at.data }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => at.money }));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => at.saved }));
const { default: Page } = await import('../page');

const lot = (symbol: string, marketValue: number) => ({ symbol, currency: 'AUD', quantity: 100, averagePrice: 40, currentPrice: marketValue / 100, marketValue, priceBarDay: '2026-12-24', priceFinal: true });
beforeEach(() => {
  at.given.mockReset();
  at.data = { mode: 'supabase', portfolio: [lot('CBA.AX', 3_800), lot('BHP.AX', 6_200)], signals: [] };
  at.saved = { state: 'saved', goal: { startDate: '2026-06-24' } };
  at.money = { baseCurrency: 'AUD', cashAvailable: 90_000, maxPositionSizePct: 15, fromProfile: true };
});
afterEach(cleanup);
const given = () => at.given.mock.calls[0]?.[0] as Record<string, unknown>;

it('gives the largest holding as a share of what is held, as Portfolio flags it: cash is not in it', async () => {
  render(await Page());
  expect(given()).toMatchObject({ share: { pct: 15, own: true }, biggest: { symbol: 'BHP.AX', pct: 62 }, since: '2026-06-24', shareUnread: false });
  expect(document.querySelectorAll('[data-source-line]').length).toBeGreaterThan(1);
});

it('works with no goal, and with nothing saved yet', async () => {
  at.saved = { state: 'none' };
  at.money = null;
  at.data = { mode: 'supabase', portfolio: [], signals: [] };
  render(await Page());
  expect(given()).toMatchObject({ share: { pct: 20, own: false }, biggest: null, since: null, shareUnread: false, none: 'You hold no shares yet.' });
});

it('says a limit that could not be read is not known, never that it is 20%', async () => {
  at.money = { unread: true };
  render(await Page());
  expect(given()).toMatchObject({ shareUnread: true });
});

it('asks someone signed out to sign in, and opens Portfolio on Solo', async () => {
  at.saved = { state: 'signed_out' };
  render(await Page());
  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
  cleanup();
  at.data = { mode: 'solo', portfolio: [], signals: [] };
  render(await Page());
  expect(screen.getByRole('link', { name: 'Open your portfolio' }).getAttribute('href')).toBe('/portfolio');
  expect(at.given).not.toHaveBeenCalled();
});

it('says when the holdings could not be read', async () => {
  at.data = { mode: 'supabase', unavailable: true, portfolio: [], signals: [] };
  render(await Page());
  expect(document.body.textContent).toMatch(/your holdings/i);
  expect(at.given).not.toHaveBeenCalled();
});
