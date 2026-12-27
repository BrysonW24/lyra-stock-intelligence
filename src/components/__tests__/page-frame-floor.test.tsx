// @vitest-environment jsdom
/**
 * The frame around every page keeps the floor, signed in and in Solo: the rail, the line about how
 * fresh the data is, the error strip, both footers, the account menu and the bell's panel draw nothing under
 * 12px, and every row and chip in the two panels is 44px. Sizes only.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/types/scanner';

let configured = true;
let client: { auth: { getSession: () => Promise<{ data: { session: { user: { id: string } } | null } }> } } | null = null;

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => configured, createSupabaseBrowserClient: () => client }));
vi.mock('@/components/DualLauncher', () => ({ DualLauncher: () => null }));
vi.mock('@/components/RatingPrompt', () => ({ RatingPrompt: () => null }));
vi.mock('@/components/DemoConversionCta', () => ({ DemoConversionCta: () => null }));
vi.mock('@/components/TickerQuickSearch', () => ({ TickerQuickSearch: () => null }));
vi.mock('@/components/simple/ViewModeToggle', () => ({ ViewModeToggle: () => null }));

import { AppShellClient } from '@/components/AppShellClient';
import { AccountMenu } from '@/components/AccountMenu';
import { AlertsBell } from '@/components/AlertsBell';

beforeEach(() => {
  configured = true;
  client = null;
  Element.prototype.scrollIntoView = vi.fn();
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const UNDER_FLOOR = /\btext-\[(8|9|10|11)(\.5)?px\]|\btext-2xs\b/;
const under = (root: ParentNode | null) =>
  Array.from(root?.querySelectorAll<HTMLElement>('[class]') ?? [])
    .filter((el) => UNDER_FLOOR.test(String(el.getAttribute('class'))))
    .map((el) => el.textContent?.trim() || el.tagName);
const frame = () => ['header', 'aside', 'footer'].flatMap((tag) => Array.from(document.querySelectorAll(tag)).flatMap(under));

const BASE_44 = /(^|\s)(min-h-11|h-11)(\s|$)/;
const LAPTOP_UNDER_28 = /(^|\s)(sm|md|lg|xl):(min-h|h)-(0|[1-6])(\s|$)/;
const shortControls = (root: ParentNode | null) =>
  Array.from(root?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])
    .filter((el) => {
      const c = String(el.getAttribute('class'));
      return !BASE_44.test(c) || LAPTOP_UNDER_28.test(c);
    })
    .map((el) => el.textContent?.trim());

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const live = (extra: Partial<DashboardData> = {}) =>
  ({ generatedFrom: 'supabase', latestRun: { finishedAt: minutesAgo(5), status: 'success', timeframe: '1h' }, ...extra }) as unknown as DashboardData;
const demo = { generatedFrom: 'demo', latestRun: { finishedAt: null, status: 'success', timeframe: '1h' } } as unknown as DashboardData;

describe('the page frame', () => {
  const scanWords = () => document.querySelector<HTMLElement>('header [data-scan-words]');

  it('signed in: the rail, the scan line and the footer are 12px or more', () => {
    render(
      <AppShellClient data={live()} viewMode="full">
        <p>page</p>
      </AppShellClient>,
    );
    expect(frame()).toEqual([]);
    const labels = Array.from(document.querySelectorAll('[data-rail-label]'));
    expect(labels.map((l) => l.textContent)).toEqual(expect.arrayContaining(['Home', 'Explore']));
    for (const label of labels) expect(label.className.split(' ')).toContain('text-xs');
    expect(scanWords()!.getAttribute('title')).toMatch(/^Alert scan finished/);
    expect(scanWords()!.className.split(' ')).toContain('text-sub');
  });

  it('signed in with live data down: the words and the strip below the bar are 12px or more', () => {
    render(
      <AppShellClient data={live({ unavailable: true } as Partial<DashboardData>)} viewMode="full">
        <p>page</p>
      </AppShellClient>,
    );
    expect(frame()).toEqual([]);
    expect(scanWords()!.textContent).toBe('Data unavailable');
    expect(scanWords()!.className.split(' ')).toContain('text-sub');
    const strip = screen.getByText(/Live data is unavailable right now/).closest('div.border-b')!;
    expect(strip.className.split(' ')).toContain('text-xs');
  });

  it('the words for a failed scan are 12px or more', () => {
    render(
      <AppShellClient data={live({ latestRun: { finishedAt: minutesAgo(600), status: 'failed', timeframe: '1h' } } as Partial<DashboardData>)} viewMode="full">
        <p>page</p>
      </AppShellClient>,
    );
    expect(frame()).toEqual([]);
    expect(scanWords()!.textContent).toBe('Last scan failed');
    expect(scanWords()!.className.split(' ')).toContain('text-sub');
  });

  it('in Solo on sample data: no scan line, and the rail and footer are 12px or more', () => {
    configured = false;
    render(
      <AppShellClient data={demo} viewMode="full">
        <p>page</p>
      </AppShellClient>,
    );
    expect(scanWords()).toBeNull();
    expect(document.querySelectorAll('[data-rail-label]').length).toBeGreaterThan(0);
    expect(frame()).toEqual([]);
  });

  it('signed out: the footer is 12px or more', () => {
    render(
      <AppShellClient data={demo} viewMode="full" signedOut>
        <p>page</p>
      </AppShellClient>,
    );
    expect(document.querySelectorAll('footer').length).toBe(1);
    expect(frame()).toEqual([]);
  });
});

describe('the account menu', () => {
  it('signed in: 12px or more, and every row 44px', async () => {
    client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) } };
    render(<AccountMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect((await screen.findByText('Signed in · Account settings')).className.split(' ')).toContain('text-xs');
    const menu = screen.getByRole('dialog', { name: 'Account menu' });
    expect(menu.querySelectorAll('a[href], button').length).toBe(7);
    expect(under(menu)).toEqual([]);
    expect(shortControls(menu).filter((name) => !name?.startsWith('🦎'))).toEqual([]);
    // The first row holds the picture and two lines, so it is taller than the rest.
    expect(screen.getByRole('link', { name: /Your account/ }).className.split(' ')).toContain('min-h-[60px]');
  });

  it('in Solo: 12px or more, and every row 44px', () => {
    configured = false;
    render(<AccountMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(screen.getByText('Solo · Settings').className.split(' ')).toContain('text-xs');
    const menu = screen.getByRole('dialog', { name: 'Account menu' });
    // The bell says Solo has none.
    expect(screen.queryByText('Alerts')).toBeNull();
    expect(screen.queryByText('Sign out')).toBeNull();
    expect(under(menu)).toEqual([]);
    expect(shortControls(menu).filter((name) => !name?.startsWith('🦎'))).toEqual([]);
  });
});

describe("the bell's panel", () => {
  it('12px or more, and every row, switch, mute and button 44px', async () => {
    client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) } };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, snoozedUntil: null })));
    render(<AlertsBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Alerts on' }));
    const panel = screen.getByRole('dialog', { name: 'Alerts' });
    fireEvent.click(screen.getByText('Mute'));
    expect(under(panel)).toEqual([]);
    expect(shortControls(panel)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: '15 minutes' }));
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeTruthy();
    expect(under(panel)).toEqual([]);
    expect(shortControls(panel)).toEqual([]);
  });
});
