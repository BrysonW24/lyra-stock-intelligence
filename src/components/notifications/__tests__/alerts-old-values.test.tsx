// @vitest-environment jsdom
/**
 * Lyra-comms Q1 and N1: every alert setting an account already holds shows the right Alerts control
 * state on the Notifications page and under the bell, and nothing is written until a tap, so
 * each one keeps sending exactly what it sent (src/lib/__tests__/alerts-control.test.ts runs the router).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences } from '@/lib/notifications/types';
import { AlertsBell } from '@/components/AlertsBell';
import { PushNotificationSetup } from '../PushNotificationSetup';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push() {}, refresh() {} }) }));
/** Set for the bell, which reads an account only for somebody signed in. */
let client: { auth: { getSession: () => Promise<{ data: { session: { user: { id: string } } } }> } } | null = null;
vi.mock('@/lib/supabase/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/client')>()),
  isSupabaseConfigured: () => true,
  createSupabaseBrowserClient: () => client,
}));

beforeEach(() => {
  const stored = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) },
    configurable: true,
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  // The device's zone matches the account's, so reading the account writes nothing back.
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Australia/Sydney' } as Intl.ResolvedDateTimeFormatOptions);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const later = () => new Date(Date.now() + 3_600_000).toISOString();

/** What /api/notifications returns for each stored setting (alert_mode, quiet_hours_enabled, mute_all, muted_until). */
const STORED: Array<{
  name: string;
  account: Partial<NotificationPreferences>;
  snooze: boolean;
  shows: 'On' | 'Quiet hours' | 'Muted' | null;
  important: boolean;
}> = [
  { name: 'never chose (no alert mode)', account: { alertMode: 'live', perStockPings: false, quietHoursEnabled: true }, snooze: false, shows: null, important: false },
  { name: 'Live with quiet hours', account: { alertMode: 'live', perStockPings: true, quietHoursEnabled: true }, snooze: false, shows: 'Quiet hours', important: false },
  { name: 'Live without quiet hours', account: { alertMode: 'live', perStockPings: true, quietHoursEnabled: false }, snooze: false, shows: 'On', important: false },
  { name: 'Quiet with quiet hours', account: { alertMode: 'quiet', perStockPings: true, quietHoursEnabled: true }, snooze: false, shows: 'Quiet hours', important: true },
  { name: 'Quiet without quiet hours', account: { alertMode: 'quiet', perStockPings: true, quietHoursEnabled: false }, snooze: false, shows: 'On', important: true },
  { name: 'Custom without quiet hours', account: { alertMode: 'custom', perStockPings: true, quietHoursEnabled: false }, snooze: false, shows: 'On', important: false },
  { name: 'Custom with quiet hours', account: { alertMode: 'custom', perStockPings: true, quietHoursEnabled: true }, snooze: false, shows: 'Quiet hours', important: false },
  { name: 'Muted', account: { alertMode: 'muted', perStockPings: false, muteAll: true, quietHoursEnabled: true }, snooze: false, shows: 'Muted', important: false },
  { name: 'Live under a running snooze', account: { alertMode: 'live', perStockPings: true, muteAll: true, quietHoursEnabled: false }, snooze: true, shows: 'On', important: false },
];

/** The account as both screens read it; `patches` is everything written back. */
function serve(row: (typeof STORED)[number]) {
  const patches: Array<Record<string, unknown>> = [];
  const snoozedUntil = row.snooze ? later() : null;
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      patches.push((JSON.parse(init.body as string) as { preferences: Record<string, unknown> }).preferences);
      return new Response('{"ok":true}');
    }
    return new Response(JSON.stringify({ ok: true, preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, ...row.account }, snoozedUntil }));
  });
  return patches;
}

const CHOICES = ['On', 'Quiet hours', 'Muted'] as const;
const pressedChoice = () => CHOICES.filter((label) => screen.queryByRole('button', { name: label })?.getAttribute('aria-pressed') === 'true');
/** Notifications has one switch: on for On and Quiet hours, off for Muted and for a reader who never chose, each in its own words. */
const OFF_SAYS = { Muted: 'Muted until you turn them on', never: 'Levels you set still arrive' } as const;

describe('each stored alert setting on the Notifications page', () => {
  it.each(STORED)('$name shows $shows and writes nothing', async (row) => {
    const patches = serve(row);
    render(<PushNotificationSetup />);
    const alerts = await screen.findByRole('switch', { name: 'Alerts' });
    await waitFor(() => expect(alerts.hasAttribute('disabled')).toBe(false));

    expect(alerts.getAttribute('aria-checked')).toBe(String(row.shows === 'On' || row.shows === 'Quiet hours'));
    for (const [shows, words] of Object.entries(OFF_SAYS)) expect(Boolean(screen.queryByText(words)), words).toBe((row.shows ?? 'never') === shows);
    expect(screen.queryByRole('button', { name: 'Quiet hours' })).toBeNull();
    // Said once, and never as set hours while they are off.
    const quiet = screen.getAllByText(/quiet/i);
    expect(quiet).toHaveLength(1);
    const hours = screen.getByRole('link', { name: /^Quiet hours/ }).textContent;
    expect(hours).toContain(row.account.quietHoursEnabled ? '10pm to 7am' : 'Off');
    expect(hours!.includes('10pm')).toBe(Boolean(row.account.quietHoursEnabled));
    fireEvent.click(screen.getByRole('button', { name: /^More alerts/ }));
    const toggle = screen.getByRole('switch', { name: 'Only the important ones' });
    expect(toggle.getAttribute('aria-checked')).toBe(String(row.important));
    expect(toggle.hasAttribute('disabled')).toBe(row.shows === 'Muted');
    expect(Boolean(screen.queryByText(/Snoozed until/))).toBe(row.snooze);
    expect(patches).toEqual([]);
  });
});

describe('each stored alert setting under the bell', () => {
  beforeEach(() => {
    client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) } };
  });
  afterEach(() => {
    client = null;
  });

  it.each(STORED)('$name shows $shows and writes nothing', async (row) => {
    const patches = serve(row);
    render(<AlertsBell />);
    const word = row.snooze ? /^Alerts: Muted until / : row.shows === 'Muted' ? 'Alerts: Muted' : row.shows === null ? 'Alerts: Not set' : 'Alerts on';
    fireEvent.click(await screen.findByRole('button', { name: word }));

    // Quiet hours is a switch of its own, said whatever else is set. The Mute row says whether one is running, and muted
    // with no end there is no such row: the button that undoes it stands at the top.
    expect(screen.getByRole('switch', { name: 'Quiet hours' }).getAttribute('aria-checked')).toBe(String(row.account.quietHoursEnabled));
    const mute = screen.queryByRole('button', { name: /^Mute/ });
    if (row.shows === 'Muted') {
      expect(mute).toBeNull();
      expect(screen.getByRole('button', { name: 'Turn back on' })).toBeTruthy();
    } else if (row.snooze) expect(mute!.textContent).toMatch(/^MuteUntil /);
    else expect(mute!.textContent).toBe('MuteOff');
    expect(screen.getByRole('status').textContent!.includes('Only the important ones.')).toBe(row.important);
    expect(patches).toEqual([]);
  });
});
