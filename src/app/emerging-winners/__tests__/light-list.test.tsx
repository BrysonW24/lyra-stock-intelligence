// @vitest-environment jsdom
/** What the page hands the browser: each row's words, and no stored company. It was 2.4 MB for a run of 297 (27 Dec 2026). */
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';

const run = vi.hoisted(() => ({ value: {} as unknown }));
const handed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/emerging-winner/load', () => ({ loadEmergingWinnerQueue: async () => run.value }));
vi.mock('@/lib/data', () => ({
  getDashboardData: async () => ({ signals: [], tickers: [{ symbol: 'T1', companyName: 'Example Co', category: 'Space' }, { symbol: 'ELSE', companyName: 'Not in the run', category: 'Banks' }] }),
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/emerging-winner/EmergingWinnerView', () => ({
  EmergingWinnerView: (props: unknown) => {
    handed(props);
    return null;
  },
}));

import Page from '@/app/emerging-winners/(list)/page';

afterEach(cleanup);

it('is a few words a name, with the scan\'s names for this run\'s companies alone', async () => {
  const queue = Array.from({ length: 297 }, (_, i) => ({ ...DEMO_QUEUE.queue[i % DEMO_QUEUE.queue.length]!, symbol: `T${i}` }));
  run.value = { ...DEMO_QUEUE, demo: false, generated_at: '2026-12-22T20:00:00Z', queue };
  render(await Page());
  const sent = JSON.stringify(handed.mock.calls[0]![0]);
  expect(sent.length).toBeLessThan(60_000);
  expect(sent).toMatch(/"symbol":"T1"[^}]*Example Co/);
  expect(sent).not.toMatch(/subsignals|contributions|analogues|Not in the run/);
});
