// @vitest-environment jsdom
/** The page carries the name the menu opens it by, on the screen and in the browser tab. */
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAV_ITEMS } from '@/lib/nav-pages';

const hoisted = vi.hoisted(() => ({ database: async (): Promise<unknown> => null }));
vi.mock('@/lib/supabase/server', async (original) => ({ ...(await original<object>()), createSupabaseServerClient: () => hoisted.database() }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ signals: [], tickers: [] }) }));
vi.mock('@/lib/ingestion/usaspending', () => ({
  resolveGovAwards: async () => ({ awards: [], source: 'live', fetchedAt: '2026-12-24T01:44:00Z', liveAwardCount: 0, readStatus: 'complete', recipientsSucceeded: 0, recipientsQueried: 0 }),
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));

import AwardsPage, { metadata } from '@/app/awards/page';
import { GovAwardsRead } from '@/components/gov/GovAwardsRead';
import { getSmallCapCompanies } from '@/lib/world-radar';
import { getDashboardData } from '@/lib/data';

afterEach(cleanup);

describe('/awards', () => {
  const menuName = NAV_ITEMS.find((item) => item.href === '/awards')!.label;

  it('opens under its menu name before the awards are read, with grey bars and no word of there being none', async () => {
    render(await AwardsPage());
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual([menuName]);
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('status').textContent).toBe('Reading USAspending');
    expect(document.querySelectorAll('[data-skeleton]').length).toBeGreaterThan(8);
    expect(screen.queryByText(/No live awards yet|No matching contracts for the small companies Lyra tracks/)).toBeNull();
  });

  it('is titled by its menu name, over what the page lists', async () => {
    render(await GovAwardsRead({ title: menuName, data: await getDashboardData() }));
    expect(menuName).toBe('Government contracts');
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual([menuName]);
    expect(screen.getByText('US contracts to companies Lyra follows')).toBeTruthy();
    // The view draws the header and the page under it; this read found nothing.
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('No matching contracts for the small companies Lyra tracks.')).toBeTruthy();
  });

  it("shows no card for the week on a copy with no database, and says it did not load only where there is one", async () => {
    const data = await getDashboardData();
    render(await GovAwardsRead({ title: menuName, data }));
    expect(screen.queryByRole('region', { name: 'New this week' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    hoisted.database = async () => { throw new Error('no database today'); };
    render(await GovAwardsRead({ title: menuName, data }));
    expect(screen.getByRole('region', { name: 'New this week' }).textContent).toContain("This week's contracts did not load");
  });

  it('names every company searched for and says the larger ones are not, and why a copy with no database has no week', async () => {
    hoisted.database = async () => null;
    const data = await getDashboardData();
    render(await GovAwardsRead({ title: menuName, data }));
    const small = getSmallCapCompanies();
    const list = screen.getByText(`The ${small.length} companies this page looks for`).closest('details')!;
    expect([...list.querySelectorAll('li')].map((row) => row.textContent)).toEqual(
      [...small].sort((a, b) => a.symbol.localeCompare(b.symbol)).map(({ symbol, name }) => `${symbol} · ${name}`));
    expect(list.textContent).toContain('It does not look for the larger companies Lyra scores.');
    expect(list.textContent).toContain('The ranking counts money added over two years, less money taken back');
    expect(list.textContent).not.toContain('New this week');
    expect(screen.getByText("This copy of Lyra does not keep a list of each week's new contracts.")).toBeTruthy();
    cleanup();
    hoisted.database = async () => { throw new Error('no database today'); };
    render(await GovAwardsRead({ title: menuName, data }));
    expect(screen.queryByText("This copy of Lyra does not keep a list of each week's new contracts.")).toBeNull();
    expect(screen.getByText(/New this week can name one of those/)).toBeTruthy();
  });

  it('names the browser tab the same', () => {
    expect(metadata.title).toBe(menuName);
  });
});
