// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { loadAlertPrefs, saveAlertPrefsOnDevice } from '@/lib/alert-prefs';
import { AlertsBell } from '../AlertsBell';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push() {}, refresh() {} }) }));
const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) } };
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true, createSupabaseBrowserClient: () => client }));

let patches: Array<Record<string, unknown>> = [];
/** What the account answers, and a note of everything saved to it. */
function account(reply: Record<string, unknown>) {
  patches = [];
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      patches.push((JSON.parse(init.body as string) as { preferences: Record<string, unknown> }).preferences);
      return new Response('{"ok":true}');
    }
    return new Response(JSON.stringify({ ok: true, snoozedUntil: null, ...reply }));
  });
}
const says = () => screen.getByRole('status').textContent;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
async function open(name: RegExp) {
  render(<AlertsBell />);
  fireEvent.click(await screen.findByRole('button', { name }));
}

beforeEach(() => {
  const stored = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('choosing under the bell during a timed mute', () => {
  it('Quiet hours keeps a mute set on another device, and saves quiet hours alone', async () => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    account({ snoozedUntil: until });
    await open(/^Alerts: Muted until/);

    // This device starts with quiet hours on (the default), so this turns them off.
    fireEvent.click(screen.getByRole('switch', { name: 'Quiet hours' }));

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ quietHoursEnabled: false, quietStart: '22:00', quietEnd: '07:00' });
    // Neither the mute nor whether stock alerts are on: the switch says quiet hours and nothing else.
    for (const other of ['mutedUntil', 'muteAll', 'alertMode']) expect(patches[0]).not.toHaveProperty(other);
    expect(loadAlertPrefs()).toMatchObject({ mode: 'live', quietHoursEnabled: false, mutedUntil: Date.parse(until) });
    expect(says()).toMatch(/^Muted until/);
  });

  it('Muted, then Turn back on, keeps it too, and Unmute ends it', async () => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    account({ snoozedUntil: until });
    await open(/^Alerts: Muted until/);

    fireEvent.click(screen.getByText('Mute'));
    press('Until I turn it back on');
    expect(says()).toBe('MutedYour alerts and briefs are stopped.');
    // One way out of it, and the focus is on it: a timed mute means nothing while everything is muted.
    expect(screen.queryByText('Mute')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Turn back on' }));
    press('Turn back on');
    expect(screen.getByText('Mute')).toBeTruthy();
    expect(says()).toMatch(/^Muted until/);
    press('Unmute');
    expect(says()).toMatch(/^Alerts on/);

    await waitFor(() => expect(patches).toHaveLength(3));
    expect(patches[0]).toMatchObject({ alertMode: 'muted', muteAll: true });
    expect(patches[1]).toMatchObject({ alertMode: 'live', muteAll: false });
    for (const choice of patches.slice(0, 2)) expect(choice).not.toHaveProperty('mutedUntil');
    expect(patches[2]).toMatchObject({ mutedUntil: null });
    // Quiet hours have their own switch, so none of the three names them.
    for (const choice of patches) expect(choice).not.toHaveProperty('quietHoursEnabled');
  });

  it('drops a mute this device still holds once the account says there is none', async () => {
    account({});
    saveAlertPrefsOnDevice({ mutedUntil: Date.now() + 3_600_000 });
    await open(/^Alerts on$/);
    expect(loadAlertPrefs().mutedUntil).toBeNull();
    expect(says()).not.toMatch(/Muted until/);
  });
});

describe('the mutes', () => {
  it.each([['15 minutes', 15], ['1 hour', 60], ['4 hours', 240]])('%s saves its end and folds away', async (name, minutes) => {
    account({});
    await open(/^Alerts on$/);
    expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(screen.getByText('Mute'));
    const before = Date.now();
    press(name);
    await waitFor(() => expect(patches).toHaveLength(1));
    const ends = Date.parse(patches[0].mutedUntil as string);
    expect(Math.abs(ends - before - minutes * 60_000)).toBeLessThan(5_000);
    expect(patches[0]).not.toHaveProperty('alertMode');
    expect(screen.queryByRole('button', { name })).toBeNull();
    // The choice that had the focus is gone, so the focus is back on its row.
    expect(document.activeElement?.textContent).toMatch(/^Mute/);
    expect(says()).toMatch(/^Muted until/);
  });

  it('Turn on, for an account that never chose, keeps its quiet hours as they were', async () => {
    account({ preferences: { perStockPings: false, alertMode: 'live', timezone: 'Australia/Sydney', quietHoursEnabled: true, quietStart: '23:00', quietEnd: '06:00' } });
    await open(/^Alerts: Not set$/);
    expect(says()).toBe('Not setAlerts about a single stock are off.Levels you set yourself still arrive.');
    patches = [];
    press('Turn on');
    await waitFor(() => expect(patches.some((saved) => saved.alertMode === 'live')).toBe(true));
    expect(patches.every((saved) => !('quietHoursEnabled' in saved))).toBe(true);
    expect(says()).toBe('Alerts onQuiet from 23:00 to 06:00.');
  });
});
