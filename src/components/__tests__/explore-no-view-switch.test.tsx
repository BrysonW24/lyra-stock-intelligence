// @vitest-environment jsdom
/** Founder, 13 Dec: the Simple/Full switch changed nothing visible in Explore, so Explore has none. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShellClient } from '@/components/AppShellClient';
import type { DashboardData } from '@/types/scanner';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => false, createSupabaseBrowserClient: () => null }));
vi.mock('@/components/DualLauncher', () => ({ DualLauncher: () => null }));
vi.mock('@/components/RatingPrompt', () => ({ RatingPrompt: () => null }));
vi.mock('@/components/AiTrialSplash', () => ({ AiTrialSplash: () => null }));

const data = { generatedFrom: 'sample', latestRun: { finishedAt: null, status: 'success', timeframe: '1h' } } as unknown as DashboardData;

beforeEach(() => {
  const store = new Map<string, string>();
  Element.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.checkVisibility = () => true;
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Explore menu', () => {
  it.each(['simple', 'full'] as const)('has no Simple/Full switch in %s view, and the account menu has the one', (viewMode) => {
    render(
      <AppShellClient data={data} viewMode={viewMode}>
        <p>page</p>
      </AppShellClient>,
    );
    fireEvent.click(document.querySelector<HTMLElement>('button[aria-haspopup="dialog"][aria-expanded]')!);
    const menu = screen.getByRole('dialog');
    expect(within(menu).queryByRole('radiogroup', { name: 'View' })).toBeNull();
    for (const role of ['button', 'radio']) expect(within(menu).queryByRole(role, { name: /^(Simple|Full)$/ })).toBeNull();
    cleanup();

    render(
      <AppShellClient data={data} viewMode={viewMode}>
        <p>page</p>
      </AppShellClient>,
    );
    fireEvent.click(document.querySelector<HTMLElement>('[aria-label="Account menu"]')!);
    const now = screen.getAllByRole('radio').filter((choice) => choice.getAttribute('aria-checked') === 'true');
    expect(now.map((choice) => choice.textContent)).toEqual([viewMode === 'simple' ? 'Simple' : 'Full']);
  });
});
