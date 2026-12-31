// @vitest-environment jsdom
/**
 * Stock alerts on Notifications (account-notifications-briefs-only.html): off is three briefs a day in place of alerts on
 * single stocks. Nothing changes until Save, nothing else on the page goes away, and no line says a brief comes when none does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { loadAlertPrefs } from '@/lib/alert-prefs';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';
import { NOTHING_SENT, stockAlertsLine } from '../AlertModeChoice';
import { ALWAYS_COME } from '../how-many';
import { PushNotificationSetup } from '../PushNotificationSetup';

beforeEach(() => {
  const stored = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) },
    configurable: true,
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Australia/Perth' } as Intl.ResolvedDateTimeFormatOptions);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const TELEGRAM = { channel_type: 'telegram', destination: 'sample-chat', is_active: true, is_verified: true };
const saved = { ...DEFAULT_NOTIFICATION_PREFERENCES, perStockPings: true, portfolioMovementAlerts: true, watchlistMovementAlerts: true, levelAlerts: true, paperTradeAlerts: false };

/** The page over this account. `patches` is everything it wrote back; `refuse` answers a save in place of yes. */
async function page(account: Record<string, unknown>, prefs: Record<string, unknown> = {}, refuse?: () => Response) {
  const patches: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      patches.push((JSON.parse(init.body as string) as { preferences: Record<string, unknown> }).preferences);
      return refuse?.() ?? new Response('{"ok":true}');
    }
    return new Response(JSON.stringify({ ok: true, snoozedUntil: null, channels: [TELEGRAM], ...account, preferences: { ...saved, ...prefs } }));
  });
  render(<PushNotificationSetup />);
  await screen.findByRole('switch', { name: 'Alerts' });
  return patches;
}

const toggle = (name: string) => screen.getByRole('switch', { name });
const isOn = (name: string) => toggle(name).getAttribute('aria-checked') === 'true';
const isGrey = (name: string) => Boolean(toggle(name).querySelector('[class*="bg-ink-3"]'));
const says = (name: string) => document.getElementById(toggle(name).getAttribute('aria-describedby') ?? '')?.textContent ?? null;
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }));
const briefs = () => screen.queryByRole('region', { name: 'Your briefs' });

describe('an account that is not offered it', () => {
  it('has the page as it was: no switch, no briefs, and nothing about them in a save', async () => {
    const patches = await page({});
    expect(screen.queryByRole('switch', { name: 'Stock alerts' })).toBeNull();
    expect(briefs()).toBeNull();
    fireEvent.click(toggle('My holdings'));
    save();
    await waitFor(() => expect(patches).toEqual([{ portfolioMovementAlerts: false }]));
  });
});

describe('Stock alerts on, for an account that may turn it off', () => {
  it('is the last row of the Alerts card, on, and says what off gives', async () => {
    await page({ stockAlertsChoice: true });
    const card = screen.getByRole('region', { name: 'Alerts' });
    expect(within(card).getAllByRole('switch').map((one) => one.getAttribute('aria-label'))).toEqual(['Alerts', 'Stock alerts']);
    expect(card.querySelector('li:last-child')?.contains(toggle('Stock alerts'))).toBe(true);
    expect([isOn('Stock alerts'), isGrey('Stock alerts'), says('Stock alerts')]).toEqual([true, false, 'Turn off for up to three briefs a day instead']);
    expect(briefs()).toBeNull();
  });

  it('writes nothing until Save, then only that choice, on Sydney time, and the top bar follows', async () => {
    const patches = await page({ stockAlertsChoice: true });
    fireEvent.click(toggle('Stock alerts'));
    expect(isOn('Stock alerts')).toBe(false);
    expect(says('Stock alerts')).toBe('Press Save to get briefs in place of stock alerts');
    expect(briefs()).not.toBeNull();
    expect(patches).toEqual([]);
    save();
    await screen.findByText('Preferences saved.');
    expect(patches).toEqual([{ stockAlerts: false, timezone: 'Australia/Sydney' }]);
    expect(says('Stock alerts')).toBe('You get up to three briefs a day instead');
    expect(loadAlertPrefs().briefsOnly).toBe(true);
  });

  it('warns before leaving briefs if the reader never opted in to automatic alerts', async () => {
    const patches = await page({ briefingsOnly: true }, { perStockPings: false });
    expect(isOn('Alerts')).toBe(true);
    fireEvent.click(toggle('Stock alerts'));
    expect(says('Stock alerts')).toBe('Press Save to stop your briefs. Then turn on Alerts for stock alerts. You cannot turn briefs back on here yet');
    save();
    await screen.findByText('Preferences saved.');
    expect(patches).toEqual([{ stockAlerts: true, timezone: 'Australia/Perth' }]);
    expect(isOn('Alerts')).toBe(false);
  });

  it('says before Save that briefs wait, for a reader with no Telegram for them to go to', async () => {
    await page({ stockAlertsChoice: true, channels: [] });
    fireEvent.click(toggle('Stock alerts'));
    expect(says('Stock alerts')).toBe('Press Save to stop stock alerts, but briefs wait until Telegram is connected');
    expect(screen.queryByText('Press Save to get briefs in place of stock alerts')).toBeNull();
  });

  it('put back before Save, it is no change at all', async () => {
    const patches = await page({ stockAlertsChoice: true });
    fireEvent.click(toggle('Stock alerts'));
    fireEvent.click(toggle('Stock alerts'));
    save();
    expect(await screen.findByText('No changes to save.')).toBeTruthy();
    expect(patches).toEqual([]);
  });

  it('a refusal is said in the server\'s words, and the account is still shown as it is', async () => {
    const line = 'Briefs only cannot be chosen on this account yet.';
    await page({ stockAlertsChoice: true }, {}, () => new Response(JSON.stringify({ ok: false, error: line }), { status: 403 }));
    fireEvent.click(toggle('Stock alerts'));
    save();
    // A notice ties its last two words with a space that does not break.
    const words = (await screen.findByRole('alert')).textContent!.replace(/\s+/g, ' ');
    expect(words).toContain('Not saved');
    expect(words).toContain(line);
    expect(says('Stock alerts')).toBe('Press Save to get briefs in place of stock alerts');
    expect(loadAlertPrefs().briefsOnly).toBeFalsy();
  });
});

describe('Stock alerts off', () => {
  it('keeps every row of the page, with the alert switches grey where they are on, and they still change', async () => {
    const patches = await page({ briefingsOnly: true, stockAlertsChoice: true });
    expect([isOn('Alerts'), says('Alerts'), isOn('Stock alerts'), says('Stock alerts')]).toEqual([true, 'Scheduled briefs, no stock alerts', false, 'You get up to three briefs a day instead']);
    for (const time of ['8 am', 'Noon', '6 pm']) expect(within(briefs()!).getByText(time)).toBeTruthy();
    expect(within(briefs()!).queryAllByRole('switch')).toEqual([]);
    expect(within(briefs()!).getByText('Monday to Friday')).toBeTruthy();
    for (const name of ['My holdings', 'My watchlist', 'Price levels I set']) expect([name, isOn(name), isGrey(name)]).toEqual([name, true, true]);
    expect([isOn('Practice trades'), isGrey('Practice trades')]).toEqual([false, false]);
    for (const row of [/^Telegram/, /^WhatsApp/, /^Slack/, /^More alerts/, /^How many/, /^Voice/]) expect(screen.getByRole('button', { name: row })).toBeTruthy();
    expect(toggle('This phone')).toBeTruthy();
    fireEvent.click(toggle('Price levels I set'));
    save();
    await waitFor(() => expect(patches).toEqual([{ levelAlerts: false }]));
  });

  it('says beside the grey switches why they are grey, on the page and in More alerts, and only while it is off', async () => {
    await page({ briefingsOnly: true, stockAlertsChoice: true });
    const card = screen.getByRole('region', { name: 'Tell me about' });
    expect(within(card).getByText(NOTHING_SENT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^More alerts/ }));
    expect(within(screen.getByRole('dialog', { name: 'More alerts' })).getByText(NOTHING_SENT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(toggle('Stock alerts'));
    expect(screen.queryByText(NOTHING_SENT)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^More alerts/ }));
    expect(within(screen.getByRole('dialog', { name: 'More alerts' })).queryByText(NOTHING_SENT)).toBeNull();
  });

  it.each(['How many', 'How alerts work'] as const)('promises no alert in %s while it is off, and says so again once it is on', async (name) => {
    await page({ briefingsOnly: true, stockAlertsChoice: true });
    const sheet = () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
      const words = screen.getByRole('dialog', { name }).textContent!;
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      return words;
    };
    const off = sheet();
    expect(off).toContain(NOTHING_SENT);
    expect(off).not.toContain(ALWAYS_COME);
    fireEvent.click(toggle('Stock alerts'));
    const on = sheet();
    expect(on).not.toContain(NOTHING_SENT);
    expect(on.includes(ALWAYS_COME)).toBe(name === 'How many');
  });

  it('offers Telegram for the briefs, not for alerts, where none is connected', async () => {
    await page({ briefingsOnly: true, channels: [] });
    expect(screen.getByText('Up to three briefs a day')).toBeTruthy();
    expect(screen.queryByText('Alerts on your names')).toBeNull();
  });

  it('never says every day over a brief that comes on weekdays only', async () => {
    await page({ briefingsOnly: true });
    expect(within(briefs()!).getByText('On Telegram, Sydney time')).toBeTruthy();
    expect(screen.getByText('Noon').closest('li')?.textContent).toContain('Monday to Friday');
  });

  it('says why a test is not sent, in place of sending one that would be held back', async () => {
    await page({ briefingsOnly: true });
    const test = screen.getByRole('button', { name: 'Send a test' });
    expect(test.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(test.getAttribute('aria-describedby')!)?.textContent).toBe('Tests are sent only while stock alerts are on.');
  });

  it('turned on and saved, the briefs go, the device zone is kept and no other alert setting is sent', async () => {
    const patches = await page({ briefingsOnly: true, stockAlertsChoice: true });
    fireEvent.click(toggle('Stock alerts'));
    expect(says('Stock alerts')).toBe('Press Save to get stock alerts in place of briefs');
    save();
    await screen.findByText('Preferences saved.');
    expect(patches).toEqual([{ stockAlerts: true, timezone: 'Australia/Perth' }]);
    expect(briefs()).toBeNull();
    expect([isOn('Stock alerts'), isGrey('My holdings')]).toEqual([true, false]);
    expect(loadAlertPrefs().briefsOnly).toBe(false);
  });

  it('warns before leaving briefs if the reader never opted in to automatic alerts', async () => {
    const patches = await page({ briefingsOnly: true }, { perStockPings: false });
    expect(isOn('Alerts')).toBe(true);
    fireEvent.click(toggle('Stock alerts'));
    expect(says('Stock alerts')).toBe('Press Save to stop your briefs. Then turn on Alerts for stock alerts. You cannot turn briefs back on here yet');
    save();
    await screen.findByText('Preferences saved.');
    expect(patches).toEqual([{ stockAlerts: true, timezone: 'Australia/Perth' }]);
    expect(isOn('Alerts')).toBe(false);
  });

  it('says before Save that there is no way back, where there is none', async () => {
    await page({ briefingsOnly: true });
    fireEvent.click(toggle('Stock alerts'));
    expect(says('Stock alerts')).toBe('Press Save to stop your briefs and get stock alerts. You cannot turn briefs back on here yet');
  });
});

describe('the line under it', () => {
  const off = { on: false, saved: false, telegram: true, canReturn: true };

  it('never says a brief comes while the briefs are stopped or have nowhere to go', () => {
    expect(stockAlertsLine(off, null)).toBe('You get up to three briefs a day instead');
    expect(stockAlertsLine(off, 'muted')).toBe('Briefs only, once Alerts is on');
    expect(stockAlertsLine(off, 'snoozed')).toBe('Briefs only, once the snooze ends');
    expect(stockAlertsLine({ ...off, telegram: false }, null)).toBe('Your briefs start once Telegram is connected');
  });

  it('names the switch in More alerts that is off, not the one beside it that is on', async () => {
    await page({ stockAlertsChoice: true }, { instantAlerts: false });
    expect([isOn('Stock alerts'), isGrey('Stock alerts'), says('Alerts')]).toEqual([true, true, 'Instant alerts are off in More alerts']);
  });
});
