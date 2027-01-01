// @vitest-environment jsdom
/** A link to one day's goal message says that day before the reader has signed in, and never repeats what is not a day. */
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GoalMessagePage from '../page';

vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ mode: 'demo', signals: [], portfolio: [], watchlist: [], tickers: [] }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null, createSupabaseServiceClient: () => null }));

const words = async (day?: string) => render(await GoalMessagePage({ searchParams: Promise.resolve(day === undefined ? {} : { day }) })).container.textContent ?? '';

// With accounts to sign in to: Solo has none, and says so instead of asking for a sign-in.
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'made-up');
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('The goal message page, signed out', () => {
  it('says the day its link asked for, over the way to sign in', async () => {
    const asked = await words('2026-12-22');
    expect(asked).toContain('Tue 22 Dec');
    expect(asked).toContain('Sign in to see your goal messages.');
    expect(await words('2026-12-17')).toContain('Thu 17 Dec');
  });

  it('says no day when none was asked for, or when what was asked for is not one', async () => {
    const plain = await words();
    cleanup();
    for (const wrong of ['2026-02-30', 'yesterday', '']) {
      expect(await words(wrong)).toBe(plain);
      cleanup();
    }
  });
});
