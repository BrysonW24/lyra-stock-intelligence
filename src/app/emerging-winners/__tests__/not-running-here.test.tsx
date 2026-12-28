// @vitest-environment jsdom
/** No page shows a log of this model's runs, so no empty state offers one. */
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const q = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const shown = vi.hoisted(() => vi.fn());
vi.mock('@/lib/emerging-winner/load', () => ({ loadEmergingWinnerQueue: async () => q.value }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ signals: [], tickers: [] }) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/components/emerging-winner/EmergingWinnerView', () => ({ EmergingWinnerView: (props: unknown) => { shown(props); return <section aria-label="Populated run">Run shown</section>; } }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));

import Page from '@/app/emerging-winners/(list)/page';
import Loading from '@/app/emerging-winners/(list)/loading';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';

afterEach(cleanup);
const links = () => screen.queryAllByRole('link').map((link) => link.getAttribute('href'));
const empty = { queue: [], generated_at: null, engine_version: '', demo: false };

describe('/emerging-winners empty states', () => {
  it('offers no run log when the model is not switched on here', async () => {
    q.value = { ...empty, demo: true };
    render(await Page());
    expect(screen.getByText('Not running here')).toBeTruthy();
    expect(screen.queryByText(/run log/)).toBeNull();
  });
  it.each([
    ['No run yet', { reason: 'no_run' }],
    ['No complete run yet', { reason: 'unfinished', runAt: '2026-12-24T09:00:00Z' }],
  ])('says "%s" and offers no run log, as Model Lab has none', async (words, reason) => {
    q.value = { ...empty, empty: reason };
    render(await Page());
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.queryByText(/run log/)).toBeNull();
    // The way back is the page's only link.
    expect(links()).toEqual(['/']);
  });
  it('says a failed read in the render\'s words under the page\'s own heading and line, with Try again and no list', async () => {
    q.value = { ...empty, unavailable: true };
    render(await Page());
    expect(screen.getByRole('heading', { name: 'Rising names' })).toBeTruthy();
    expect(screen.getByText('Small companies that resemble past winners')).toBeTruthy();
    const frame = screen.getByRole('region', { name: 'Data unavailable' });
    expect(frame.textContent!.replace(/\s+/g, ' ')).toContain('Lyra could not read the Emerging Winner run. Nothing is shown in its place.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(links()).toEqual(['/']);
    expect(screen.queryByText('Not running here')).toBeNull();
    expect(screen.queryByText(/Ranked in this run|run log/)).toBeNull();
  });
  it('shows an accessible pending frame before the queue arrives', () => {
    render(<Loading />);
    expect(screen.getByText('Rising names')).toBeTruthy();
    expect(screen.queryByText('Run shown')).toBeNull();
  });
  it('hands a completed queue to the populated view', async () => {
    q.value = { ...DEMO_QUEUE, demo: false, queue: [DEMO_QUEUE.queue[0]], generated_at: '2026-12-28T01:00:00Z' };
    render(await Page());
    expect(screen.getByRole('region', { name: 'Populated run' })).toBeTruthy();
    expect(shown).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Not running here')).toBeNull();
  });
});
