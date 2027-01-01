/**
 * The Updates page tells its story parts whose page it is, so "Where sources agree" asks about a name only on an
 * account's own page (v4-10). The page is drawn with everything around it stubbed, as
 * src/lib/world/__tests__/updates-page.test.tsx draws it.
 */
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const at = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/lib/data', () => ({
  getDashboardData: async () => ({ generatedFrom: 'supabase', mode: 'supabase', signals: [], alerts: [], tickers: [], portfolio: [], watchlist: [], signalChanges: [], scoreHistory: [], ...at.data }),
}));
vi.mock('@/lib/updates/saved-read', () => ({ loadLatestReadCopy: async () => null }));
vi.mock('@/lib/updates/store', () => ({ updatesAvailable: () => true, loadLatestRead: async () => null, loadFacts: async () => null }));
vi.mock('@/lib/briefing-live', () => ({ readLatestBriefing: async () => ({ status: 'empty' }) }));
vi.mock('@/lib/world/fetch', () => ({ getWorldSnapshot: () => new Promise(() => undefined) }));

import UpdatesPage from '@/app/updates/page';
import { MarketReadView } from '@/components/updates/MarketReadView';
import { StoryParts } from '@/components/updates/StoryParts';

afterEach(() => {
  at.data = {};
});

describe('the Updates page', () => {
  /** The story parts the page hands to its read. */
  const partsOf = async (): Promise<ReactElement> => {
    const page = (await UpdatesPage()) as ReactElement;
    const find = (node: ReactNode): ReactElement | null => {
      if (Array.isArray(node)) return node.map(find).find(Boolean) ?? null;
      if (!isValidElement(node)) return null;
      return node.type === MarketReadView ? node : find((node.props as { children?: ReactNode }).children);
    };
    return (find(page)!.props as { story: ReactElement }).story;
  };

  it('tells the story parts it is an account\'s page', async () => {
    const parts = await partsOf();
    expect(parts.type).toBe(StoryParts);
    expect(parts.props).toEqual({ page: { mode: 'supabase' } });
  });

  it('tells them when it is a visitor looking around', async () => {
    at.data = { lookAround: true };
    expect((await partsOf()).props).toEqual({ page: { mode: 'supabase', lookAround: true } });
  });
});
