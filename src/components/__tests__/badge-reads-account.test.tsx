// @vitest-environment jsdom
/** The bell reads the account on load: no menu has to be opened first. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ current: { user: { id: 'u1' } } as { user: { id: string } } | null, authListener: null as null | ((event: string, session: { user: { id: string } } | null) => void) }));
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseBrowserClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: session.current } }),
      onAuthStateChange: (cb: (event: string, session: { user: { id: string } } | null) => void) => {
        session.authListener = cb;
        return { data: { subscription: { unsubscribe: () => { session.authListener = null; } } } };
      },
    },
  }),
}));

import { AlertsBell } from '@/components/AlertsBell';
import { loadAlertPrefs, readAccountSnooze, saveAlertPrefs } from '@/lib/alert-prefs';

/** The bell, by the state it says to a screen reader. */
const bell = (name: string) => screen.getByRole('button', { name });
const bellNow = (name: string) => screen.queryByRole('button', { name });
/** What the open panel says first. */
const says = () => screen.getByRole('status').textContent;

const calls: { url: string; method?: string; body?: string }[] = [];
let briefingsOnly = false;
let account: { perStockPings: boolean; alertMode: string; timezone: string; quietHoursEnabled?: boolean; levelAlerts?: boolean } = { perStockPings: false, alertMode: 'live', timezone: 'Australia/Sydney' };

beforeEach(() => {
  calls.length = 0;
  session.current = { user: { id: 'u1' } };
  briefingsOnly = false;
  account = { perStockPings: false, alertMode: 'live', timezone: 'Australia/Sydney' };
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    configurable: true,
  });
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'America/New_York' } as Intl.ResolvedDateTimeFormatOptions);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: init?.body as string | undefined });
    return { json: async () => ({ snoozedUntil: null, ...(briefingsOnly && { briefingsOnly }), preferences: account }) };
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('alert badge when the account read fails', () => {
  it.each([
    ['offline', () => Promise.reject(new Error('offline'))],
    ['non-JSON', () => Promise.resolve({ json: async () => { throw new Error('not json'); } })],
    ['a demo reply', () => Promise.resolve({ json: async () => ({ demo: true }) })],
  ])('stays neutral, never a green Alerts on, on %s', async (_name, reply) => {
    vi.stubGlobal('fetch', vi.fn(reply));
    render(<AlertsBell />);
    await new Promise((r) => setTimeout(r, 30));
    expect(bell('Alerts')).toBeTruthy();
    expect(bellNow('Alerts on')).toBeNull();
  });
});

describe('alert badge on a fresh load', () => {
  it('shows a neutral placeholder, never Alerts on, before the account read returns', async () => {
    render(<AlertsBell />);
    expect(bell('Alerts')).toBeTruthy();
    expect(bellNow('Alerts on')).toBeNull();
    await waitFor(() => expect(bellNow('Alerts')).toBeNull());
  });

  it('says Not set, not Alerts on, for an account with no chosen mode, without the menu being opened', async () => {
    render(<AlertsBell />);
    await waitFor(() => expect(bell('Alerts: Not set')).toBeTruthy());
    expect(bellNow('Alerts on')).toBeNull();
  });

  it('stores the device timezone on load', async () => {
    render(<AlertsBell />);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'PATCH')!.body!)).toEqual({ preferences: { timezone: 'America/New_York' } });
  });

  it('leaves an account on briefs only on Sydney time, on load and when it is snoozed from here', async () => {
    briefingsOnly = true;
    account = { perStockPings: true, alertMode: 'live', timezone: 'Australia/Sydney' };
    render(<AlertsBell />);
    await waitFor(() => expect(loadAlertPrefs().briefsOnly).toBe(true));
    await act(async () => {});
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    saveAlertPrefs({ mutedUntil: Date.parse('2026-12-08T00:00:00Z') });
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'PATCH')!.body!).preferences).toMatchObject({ timezone: 'Australia/Sydney' });
  });

  // This device's default is Quiet hours over Live; each row differs from it, so the bell must have read the account.
  it.each([
    ['muted', false, true, 'Alerts: Muted', 'MutedYour alerts and briefs are stopped.'],
    ['quiet', true, true, 'Alerts on', 'Alerts onOnly the important ones.Quiet from 22:00 to 07:00.'],
    ['custom', true, false, 'Alerts on', 'Alerts on'],
  ])('shows the account\'s %s mode, not the device default, without the menu', async (alertMode, perStockPings, quietHoursEnabled, label, words) => {
    account = { perStockPings, alertMode, timezone: 'America/New_York', quietHoursEnabled };
    render(<AlertsBell />);
    await waitFor(() => expect(bell(label)).toBeTruthy());
    fireEvent.click(bell(label));
    expect(says()).toBe(words);
    expect(bellNow('Alerts: Not set')).toBeNull();
  });

  it('reads again as it opens, so a change made on another device shows at once', async () => {
    account = { perStockPings: true, alertMode: 'live', timezone: 'America/New_York', quietHoursEnabled: false };
    render(<AlertsBell />);
    await waitFor(() => expect(bell('Alerts on')).toBeTruthy());
    account = { ...account, alertMode: 'muted' };
    fireEvent.click(bell('Alerts on'));
    // What it said stays until the account answers: no "Checking" in between.
    expect(says()).toBe('Alerts on');
    await waitFor(() => expect(says()).toBe('MutedYour alerts and briefs are stopped.'));
  });

  it('keeps Turn on when it is pressed while the account is still being read', async () => {
    render(<AlertsBell />);
    await waitFor(() => expect(bell('Alerts: Not set')).toBeTruthy());
    let answer = () => {};
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) =>
      init?.method === 'PATCH'
        ? Promise.resolve({ ok: true, json: async () => ({ ok: true }) })
        : new Promise((resolve) => { answer = () => resolve({ json: async () => ({ snoozedUntil: null, preferences: account }) }); })));
    fireEvent.click(bell('Alerts: Not set'));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    // The answer was on its way before the press, so it still says the account never chose.
    await act(async () => {
      answer();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(loadAlertPrefs().modeChosen).toBe(true);
    expect(bellNow('Alerts: Not set')).toBeNull();
  });

  it('does not promise the levels a reader set once they have switched those off', async () => {
    account = { perStockPings: false, alertMode: 'live', timezone: 'America/New_York', levelAlerts: false };
    render(<AlertsBell />);
    await waitFor(() => expect(bell('Alerts: Not set')).toBeTruthy());
    fireEvent.click(bell('Alerts: Not set'));
    expect(says()).toBe('Not setAlerts about a single stock are off.');
  });

  it('asks the server nothing for a signed-out visitor', async () => {
    session.current = null;
    render(<AlertsBell />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toHaveLength(0);
  });

  it('reads a neutral Alerts, never Alerts on, for a signed-out visitor (the demo tour has no alerts)', async () => {
    session.current = null;
    render(<AlertsBell />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(bell('Alerts')).toBeTruthy();
    expect(bellNow('Alerts on')).toBeNull();
  });
});

describe('a reply with a snooze and no preferences', () => {
  it('applies and saves the snooze on this device and counts as an answer', async () => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ snoozedUntil: until }) })));
    expect(await readAccountSnooze()).toBe(true);
    expect(loadAlertPrefs().mutedUntil).toBe(Date.parse(until));
  });
});

describe('a neutral badge recovers and explains itself', () => {
  const failing = () => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) })));

  it('re-reads on window focus after a failed read', async () => {
    failing();
    render(<AlertsBell />);
    await new Promise((r) => setTimeout(r, 20));
    expect(bell('Alerts')).toBeTruthy();
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ snoozedUntil: null, preferences: account }) })));
    // Within 30 seconds of the last read a focus is ignored; after that it re-reads.
    const t = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(t + 31_000);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(bell('Alerts: Not set')).toBeTruthy());
  });

  it('keeps a settled badge when a later refresh fails, and reads at most once every 30 seconds', async () => {
    account = { perStockPings: true, alertMode: 'quiet', timezone: 'America/New_York' };
    render(<AlertsBell />);
    await waitFor(() => expect(bell('Alerts on')).toBeTruthy());
    const fetchCount = () => (fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    const afterFirst = fetchCount();
    // A focus straight away is throttled: no request.
    act(() => void window.dispatchEvent(new Event('focus')));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchCount()).toBe(afterFirst);
    // Later, the API fails on refocus: the real mode label stays, never neutral Alerts.
    const t = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(t + 31_000);
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) })));
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 20));
    expect(bell('Alerts on')).toBeTruthy();
    expect(bellNow('Alerts')).toBeNull();
  });

  it('updates when the reader signs in without a reload', async () => {
    session.current = null;
    render(<AlertsBell />);
    await new Promise((r) => setTimeout(r, 20));
    expect(bell('Alerts')).toBeTruthy();
    session.current = { user: { id: 'u1' } };
    act(() => session.authListener?.('SIGNED_IN', session.current));
    await waitFor(() => expect(bell('Alerts: Not set')).toBeTruthy());
  });

  it('a tap says why: sign in when signed out', async () => {
    session.current = null;
    render(<AlertsBell />);
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(bell('Alerts'));
    expect(says()).toBe('Sign in to set up alerts');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    // Their settings belong to an account, so there is no way in to them yet.
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Notification settings' })).toBeNull();
  });

  it('a tap says it is checking, not that it failed, while the first read is still going', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    render(<AlertsBell />);
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(bell('Alerts'));
    expect(says()).toBe('AlertsChecking your alert settings.');
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('a tap says why, and Try again reads it again, when the read failed', async () => {
    failing();
    render(<AlertsBell />);
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(bell('Alerts'));
    // Opening reads once more by itself, so the count starts after that.
    await new Promise((r) => setTimeout(r, 20));
    expect(says()).toBe('AlertsCould not read your alert settings.');
    const before = (fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBeGreaterThan(before));
  });
});

describe('an account change never shows the last account\'s mode', () => {
  it('SIGNED_OUT inside the throttle window goes neutral at once; then a failing read for account B stays neutral', async () => {
    account = { perStockPings: true, alertMode: 'live', timezone: 'America/New_York' };
    render(<AlertsBell />);
    await waitFor(() => expect(bell('Alerts on')).toBeTruthy());
    // Signed out within 30 seconds of the last read: not throttled, no read, neutral Alerts and no Alerts on.
    session.current = null;
    act(() => session.authListener?.('SIGNED_OUT', null));
    await waitFor(() => expect(bell('Alerts')).toBeTruthy());
    expect(bellNow('Alerts on')).toBeNull();
    // Account B signs in, and its read fails: neutral, never account A's label from this device's saved prefs.
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) })));
    session.current = { user: { id: 'u2' } };
    act(() => session.authListener?.('SIGNED_IN', session.current));
    await new Promise((r) => setTimeout(r, 30));
    expect(bell('Alerts')).toBeTruthy();
    expect(bellNow('Alerts on')).toBeNull();
  });
});
