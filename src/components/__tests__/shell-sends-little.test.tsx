/** The frame goes to the browser with every page, so it is given three facts about the data and none of its rows. */
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => null, createSupabaseServerClient: async () => null }));
vi.mock('@/lib/looking-around-server', () => ({ lookingAroundNow: async () => null }));

import { AppShell } from '@/components/AppShell';
import { AppShellClient } from '@/components/AppShellClient';
import { demoDashboardData } from '@/lib/demo-data';

function find(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    const found = child.type === type ? child : find(child.props.children as ReactNode, type);
    if (found) return found;
  }
  return undefined;
}

it('sends the browser where the data came from, when it was scanned and whether it loaded', async () => {
  const data = { ...demoDashboardData, unavailable: true };
  expect(data.signals.length).toBeGreaterThan(0);
  const frame = find(await AppShell({ data, children: 'The page' }), AppShellClient)!;
  expect(frame.props.data).toEqual({ generatedFrom: data.generatedFrom, latestRun: data.latestRun, unavailable: true });
  expect(JSON.stringify(frame.props).length).toBeLessThan(2_000);
});
