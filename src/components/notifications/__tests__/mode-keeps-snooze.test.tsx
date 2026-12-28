// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';
import { loadAlertPrefs, saveAlertPrefsOnDevice, snoozeEndLabel } from '@/lib/alert-prefs';
import { PushNotificationSetup } from '../PushNotificationSetup';

beforeEach(() => {
  const stored = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) },
    configurable: true,
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

/** The account as the screen sees it; `patches` is what the screen wrote back. */
function account(muteAll: boolean, snoozedUntil: string | null, briefingsOnly = false) {
  const patches: Array<Record<string, unknown>> = [];
  const state = { muteAll };
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const sent = (JSON.parse(init.body as string) as { preferences: Record<string, unknown> }).preferences;
      patches.push(sent);
      if (sent.muteAll === false) state.muteAll = snoozedUntil !== null;
      return new Response('{"ok":true}');
    }
    return new Response(
      JSON.stringify({ ok: true, briefingsOnly, preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, muteAll: state.muteAll }, snoozedUntil }),
    );
  });
  return patches;
}

it('shows the three Sydney editions instead of per-stock controls for a briefing-only account', async () => {
  account(false, null, true);
  render(<PushNotificationSetup />);
  expect(await screen.findByText('Your briefs')).toBeTruthy();
  for (const label of ['8 am', 'Noon', '6 pm']) expect(screen.getByText(label)).toBeTruthy();
  expect(screen.getByText('On Telegram, Sydney time')).toBeTruthy();
  expect(screen.getByText('Noon').closest('li')?.textContent).toContain('Monday to Friday');
  for (const time of ['8 am', '6 pm']) expect(screen.getByText(time).closest('li')?.textContent).toContain('Every day');
  expect(screen.queryByText(/three briefs a day/i)).toBeNull();
  expect(screen.queryByText('How many')).toBeNull();
  // The one switch mutes the briefs too, and no brief has a switch of its own.
  expect(screen.getAllByRole('switch').map((one) => one.getAttribute('aria-label'))).toEqual(['Alerts']);
});

// The Alerts control's On: unmuted, with the saved quiet hours left as they are.
const on = () => screen.getByRole('switch', { name: 'Alerts' });
const chooseOn = async () => {
  fireEvent.click(on());
  await waitFor(() => expect(on().getAttribute('aria-checked')).toBe('true'));
};

describe('an Alerts switch that did not save', () => {
  it.each([
    ['the connection is lost', () => { throw new TypeError('Failed to fetch'); }, 'Check your connection and try again.'],
    ['the server fails', () => new Response('{"ok":false,"error":"relation does not exist"}', { status: 500 }), 'Check your connection and try again.'],
    ['the reader was signed out', () => new Response('{"ok":false,"error":"Sign in to set up notifications."}', { status: 401 }), 'Sign in to set up notifications.'],
  ])('when %s: says so under the switch, which is back where it was', async (_when, answer, line) => {
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? answer() : new Response(JSON.stringify({ ok: true, preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, perStockPings: true }, snoozedUntil: null })));
    render(<PushNotificationSetup />);
    const alerts = await screen.findByRole('switch', { name: 'Alerts' });
    const before = alerts.getAttribute('aria-checked');
    fireEvent.click(alerts);
    const notice = await screen.findByRole('alert');
    const words = notice.textContent!.replace(/\s+/g, ' ');
    for (const said of ['Alerts not saved', 'The switch is back where it was.', line]) expect(words).toContain(said);
    // A browser's or a database's own error is not for a reader.
    expect(words).not.toMatch(/fetch|relation/);
    expect(alerts.getAttribute('aria-checked')).toBe(before);
    // Between the switch and the places alerts go, and Save keeps its own word: there is nothing of its to try again.
    expect(screen.getByRole('region', { name: 'Alerts' }).compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Send to' }).compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.getByRole('button', { name: /save preferences/i })).toBeTruthy();
  });
});

describe('choosing in the Alerts control on the notification screen', () => {
  it('leaves a snooze running and still says when it ends', async () => {
    const until = inAnHour();
    const patches = account(true, until);
    saveAlertPrefsOnDevice({ mutedUntil: Date.parse(until) });

    render(<PushNotificationSetup />);
    await screen.findByText(/Snoozed until/);
    await chooseOn();

    expect(patches[0]).toMatchObject({ alertMode: 'live', muteAll: false });
    expect(patches[0]).not.toHaveProperty('quietHoursEnabled');
    expect(patches[0]).not.toHaveProperty('mutedUntil');
    expect(loadAlertPrefs()).toMatchObject({ mode: 'live', quietHoursEnabled: true, mutedUntil: Date.parse(until) });
    expect(screen.getByText(/Snoozed until/).textContent).toContain(snoozeEndLabel(until));
  });

  it('ends a mute that has no end time', async () => {
    const patches = account(true, null);
    saveAlertPrefsOnDevice({ mode: 'muted' });

    render(<PushNotificationSetup />);
    await screen.findByText('Muted until you turn them on');
    await chooseOn();

    expect(patches[0]).toMatchObject({ alertMode: 'live', muteAll: false });
    expect(patches[0]).not.toHaveProperty('quietHoursEnabled');
    expect(screen.getByText('10pm to 7am')).toBeTruthy();
    expect(screen.queryByText('Muted until you turn them on')).toBeNull();
    expect(loadAlertPrefs()).toMatchObject({ mode: 'live', mutedUntil: null });
  });

  it('keeps the snooze through a settings save made afterwards', async () => {
    const patches = account(true, inAnHour());

    render(<PushNotificationSetup />);
    await screen.findByText(/Snoozed until/);
    await chooseOn();
    const [save] = screen.getAllByRole('button', { name: /save preferences/i });
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('switch', { name: 'My holdings' }));
    fireEvent.click(save);

    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).not.toHaveProperty('muteAll');
    expect(patches[1]).not.toHaveProperty('mutedUntil');
  });

  it('drops a snooze this device still holds after it was ended elsewhere', async () => {
    account(false, null);
    saveAlertPrefsOnDevice({ mutedUntil: Date.parse(inAnHour()) });

    render(<PushNotificationSetup />);
    await screen.findByText('Levels you set still arrive');
    await chooseOn();

    expect(loadAlertPrefs().mutedUntil).toBeNull();
  });
});
