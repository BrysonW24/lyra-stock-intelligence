// @vitest-environment jsdom
/**
 * Links into setup from inside the app. An account that has finished setup is sent home from a plain
 * /onboarding address (board row 494; the middleware test holds that rule), so a link shown to such a
 * reader has to carry ?replay=1 or ?beat=, or it does nothing.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/types/scanner';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/components/DualLauncher', () => ({ DualLauncher: () => null }));
vi.mock('@/components/RatingPrompt', () => ({ RatingPrompt: () => null }));
vi.mock('@/components/DemoConversionCta', () => ({ DemoConversionCta: () => null }));
vi.mock('@/components/AlertsBell', () => ({ AlertsBell: () => null }));
vi.mock('@/components/TickerQuickSearch', () => ({ TickerQuickSearch: () => null }));
vi.mock('@/components/simple/ViewModeToggle', () => ({ ViewModeToggle: () => null }));
vi.mock('@/lib/onboarding-summary', async (orig) => ({ ...(await orig<object>()), loadOnboardingSummary: () => null }));

import { AppShellClient } from '@/components/AppShellClient';
import { EducationCarousel } from '@/components/education/EducationCarousel';
import { TradePlanCard } from '@/components/plan/TradePlanCard';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Every link on the page that goes into setup. */
const setupLinks = () => Array.from(document.querySelectorAll('a[href^="/onboarding"]'), (link) => link.getAttribute('href') ?? '');
const opensForAFinishedAccount = (href: string) => /[?&](replay=1|beat=)/.test(href);

describe('links into setup that a finished account can reach', () => {
  it('the account menu\'s "Change my setup" row (the label #351 gave it)', () => {
    const data = { generatedFrom: 'supabase', latestRun: { finishedAt: null, status: 'success', timeframe: '1h' } } as unknown as DashboardData;
    render(
      <AppShellClient data={data} viewMode="full" shortNav={false}>
        <p>page</p>
      </AppShellClient>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(screen.getByRole('link', { name: 'Change my setup' }).getAttribute('href')).toBe('/onboarding?replay=1');
    expect(setupLinks().every(opensForAFinishedAccount)).toBe(true);
  });

  it('"Set up Lyra" under the Learn carousel', () => {
    render(<EducationCarousel />);
    expect(setupLinks()).toEqual(['/onboarding?replay=1']);
  });

  it('"guided setup" in the trade plan, shown when no cash figure is saved', () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    render(<TradePlanCard symbols={[{ symbol: 'NVDA', close: 132.82 } as never]} defaultAccountSize={5000} baseCurrency="USD" defaultMaxPositionPct={20} hasCapitalOnFile={false} />);
    expect(setupLinks()).toEqual(['/onboarding?beat=capital&only=1']);
  });
});
