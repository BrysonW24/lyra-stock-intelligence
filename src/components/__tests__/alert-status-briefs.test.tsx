// @vitest-environment jsdom
/**
 * Briefs only with a mute, a snooze or neither: the header, Home and Notifications must agree, and none
 * may say the briefs arrive while send-edition skips them (mute_all, alert_mode 'muted', a running snooze).
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseBrowserClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { AlertStatusBadge } from '@/components/AlertStatusBadge';
import { AlertModeChoice } from '@/components/notifications/AlertModeChoice';
import { PushNotificationSetup } from '@/components/notifications/PushNotificationSetup';
import { alertFactsFromRow, alertStatus, type AlertStatusRow } from '@/lib/alert-status';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';

const later = () => new Date(Date.now() + 3_600_000).toISOString();

type Case = { name: string; alertMode: string; muteAll: boolean; snoozed: boolean; word: string };
const CASES: Case[] = [
  { name: 'mute_all', alertMode: 'live', muteAll: true, snoozed: false, word: 'Alerts off' },
  { name: "alert_mode 'muted'", alertMode: 'muted', muteAll: true, snoozed: false, word: 'Alerts off' },
  { name: 'a running snooze', alertMode: 'live', muteAll: false, snoozed: true, word: 'Alerts off' },
  { name: 'no mute', alertMode: 'live', muteAll: false, snoozed: false, word: 'Briefs only' },
];

let current: Case = CASES[0];
const answer = () => ({
  ok: true,
  briefingsOnly: true,
  snoozedUntil: current.snoozed ? later() : null,
  channels: [],
  preferences: {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    timezone: 'Australia/Sydney',
    alertMode: current.alertMode,
    perStockPings: current.alertMode !== 'muted',
    // The API's muteAll also counts a running snooze, as the dispatcher does.
    muteAll: current.muteAll || current.snoozed,
  },
});

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    configurable: true,
  });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
    new Response(JSON.stringify(init?.method === 'PATCH' ? { ok: true } : answer()))));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(CASES)('briefs only with $name', (c) => {
  beforeEach(() => {
    current = c;
  });

  it('the header says the shared word, and never that briefs arrive while they are stopped', async () => {
    render(<AlertStatusBadge />);
    const badge = await screen.findByRole('button', { name: new RegExp(`^${c.word}`) });
    const title = badge.getAttribute('title') ?? '';
    if (c.word === 'Briefs only') {
      expect(title).toBe('Briefs only, no stock alerts - tap to change');
    } else {
      expect(title).toContain('briefs stopped too');
    }
  });

  it('Home reads the stored row to the same word', () => {
    const row: AlertStatusRow = {
      frequency: 'briefings_only',
      alerts_enabled: true,
      alert_mode: c.alertMode,
      mute_all: c.muteAll,
      muted_until: c.snoozed ? later() : null,
    };
    expect(alertStatus(alertFactsFromRow(row, DEFAULT_NOTIFICATION_PREFERENCES)).word).toBe(c.word);
  });

  it('Notifications says what reaches the reader, from the account it loaded', async () => {
    const { container } = render(<PushNotificationSetup />);
    const alerts = await screen.findByRole('switch', { name: 'Alerts' });
    await waitFor(() => expect(container.textContent).not.toContain('Loading'));
    const on = alerts.getAttribute('aria-checked') === 'true';
    const text = container.textContent ?? '';
    if (c.snoozed) {
      expect(text).toMatch(/Snoozed until .+, with no briefs until then/);
      expect(on).toBe(true);
    } else if (c.word === 'Alerts off') {
      expect(on).toBe(false);
      expect(text).toContain('Muted, and your briefs are stopped too');
    } else {
      expect(on).toBe(true);
      expect(text).toContain('Three briefs a day, no stock alerts');
    }
    expect(text).not.toContain(c.word === 'Briefs only' ? 'stopped too' : 'Three briefs a day');
  });
});

describe('the choice under briefs only', () => {
  it('a lasting mute turns the switch off and never says the briefs arrive', () => {
    const status = alertStatus({ briefsOnly: true, muted: true, stockAlertsOff: false, modeChosen: true, quietHoursEnabled: false, quietStart: '23:00', quietEnd: '06:00' });
    expect(status).toMatchObject({ word: 'Alerts off', title: 'Alerts off, briefs stopped too' });
    const html = renderToStaticMarkup(<AlertModeChoice choice="muted" busy={false} onChoose={() => {}} status={status} />);
    expect(html).toContain('aria-checked="false"');
    expect(html).not.toContain('Three briefs a day');
  });
});
