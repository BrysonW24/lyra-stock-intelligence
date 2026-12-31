// @vitest-environment jsdom
/**
 * Row 471: at 320px the header search was squeezed to 34px, too narrow for "Search", because the alert pill kept its
 * word. The bell that took its place has no word at any width: it says its state to a screen reader and in its panel.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertsBell } from '@/components/AlertsBell';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) } };
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true, createSupabaseBrowserClient: () => client }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the bell leaves the search its room (row 471)', () => {
  it('takes 44px and no more, and keeps its state for screen readers', async () => {
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ snoozedUntil: null, preferences: { perStockPings: false, alertMode: 'muted', timezone: 'Australia/Sydney' } }) }));
    render(<AlertsBell />);
    const bell = await screen.findByRole('button', { name: 'Alerts: Muted' });
    expect(bell.textContent).toBe('');
    expect(bell.className.split(' ')).toEqual(expect.arrayContaining(['h-11', 'w-11']));
  });
});
