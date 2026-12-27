// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';
import { getExistingPushSubscription, subscribeToPush } from '@/lib/push/client';
import { OnboardingChannels } from '../OnboardingChannels';
import { PushNotificationSetup } from '../PushNotificationSetup';

vi.mock('@/lib/push/client', () => ({
  getPushSupportStatus: () => ({ supported: true, permission: 'granted', standalone: true }),
  getExistingPushSubscription: vi.fn(),
  subscribeToPush: vi.fn(),
}));

const fixture = {
  ok: true,
  preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, perStockPings: true, quietHoursEnabled: false, mutedSymbols: ['AMD'] },
  telegramConnect: true,
  channels: [],
  push: { configured: true, vapidPublicKey: 'fixture', activeSubscriptions: 0 },
};
const verified = { channel_type: 'telegram', is_verified: true, destination: 'verified' };
const url = 'https://t.me/ExampleBot?start=pTEST';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** One place under Send to: its name and what it is set to. */
const place = (name: string) => within(screen.getByRole('region', { name: 'Send to' })).getByText(name).closest('li')!;
const writes: { path: string; method: string; body?: unknown }[] = [];

function serve(read: () => unknown, write: (path: string) => unknown = () => ({ ok: true })) {
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (!init?.method || init.method === 'GET') return Response.json(read());
    writes.push({ path, method: init.method, body: init.body && JSON.parse(String(init.body)) });
    return Response.json(write(path));
  });
}

beforeEach(() => {
  installMemoryStorage();
  vi.spyOn(window, 'open').mockReturnValue(null);
  writes.length = 0;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('connecting a delivery channel', () => {
  it('lets onboarding continue without calling a provider, posting or requesting permission', async () => {
    const skip = vi.fn();
    serve(() => fixture);
    render(<OnboardingChannels onContinue={skip} />);
    await screen.findByText('Telegram');
    // telegram-connect-v3.html: alerts are what reaches every account, so the summary is not promised here.
    expect(screen.getByText('Alerts on your names')).toBeTruthy();
    expect(screen.queryByText(/summary each morning/)).toBeNull();
    // The phone's line shows once this browser's support has been read, a moment after the account.
    expect(await screen.findByText('Alerts about your names')).toBeTruthy();
    expect(screen.queryByText(/morning and evening read/i)).toBeNull();
    fireEvent.click(button('Not now'));
    expect(skip).toHaveBeenCalledOnce();
    expect(skip).toHaveBeenCalledWith(false);
    expect(writes).toEqual([]);
    expect(window.open).not.toHaveBeenCalled();
    expect(subscribeToPush).not.toHaveBeenCalled();
  });

  it('passes the confirmed phone permission to the final onboarding save', async () => {
    const finish = vi.fn();
    const sub = { endpoint: 'https://example.invalid/sub', toJSON: () => ({ endpoint: 'https://example.invalid/sub' }) };
    vi.mocked(subscribeToPush).mockResolvedValue(sub as unknown as PushSubscription);
    serve(() => fixture);
    render(<OnboardingChannels onContinue={finish} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(finish).toHaveBeenCalledWith(true);
    expect(writes.map((r) => r.path)).toEqual(['/api/push/subscribe']);
  });

  it('keeps a fallback link, waits for verified Telegram and preserves an unsaved category change', async () => {
    let linked = false;
    serve(() => ({ ...fixture, marketReads: { on: true }, channels: [{ ...verified, is_verified: linked }] }), () => ({ ok: true, url }));
    render(<PushNotificationSetup />);
    await screen.findByText('A morning and evening read, and alerts on your names');
    const holdings = screen.getByRole('switch', { name: 'My holdings' });
    // The sizes are said in words on the row, and drawn in How alerts work.
    expect(within(holdings.closest('li')!).getByText('5, 10, 15 and 20% from what you paid')).toBeTruthy();
    expect(screen.queryByRole('img', { name: /counted from what you paid$/ })).toBeNull();
    fireEvent.click(button('How alerts work'));
    expect(within(screen.getByRole('dialog', { name: 'How alerts work' })).getByRole('img', { name: /counted from what you paid$/ })).toBeTruthy();
    fireEvent.click(button('Done'));
    fireEvent.click(holdings);
    fireEvent.click(button('Connect Telegram'));
    const link = await screen.findByRole('link', { name: /Open Telegram/ });
    expect(link.getAttribute('href')).toBe(url);
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(window.open).toHaveBeenCalledOnce();
    expect(writes).toEqual([{ path: '/api/notifications/telegram/pair', method: 'POST' }]);
    linked = true;
    // The screen listens for the reader coming back to the window once its link is on show, and attaches that
    // listener in an effect just after the link renders. One focus fired in the same tick can land before it,
    // leaving only the 3-second poll, which is longer than this wait. So return to the window until it is heard.
    await waitFor(() => {
      fireEvent.focus(window);
      expect(screen.getByText('Telegram connected.')).toBeTruthy();
    });
    expect(holdings.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('link', { name: /Open Telegram/ })).toBeNull();
    fireEvent.click(button('Save preferences'));
    expect(writes[1].body).toEqual({ preferences: { portfolioMovementAlerts: false } });
    await screen.findByText('Preferences saved.');
    fireEvent.click(button('Save preferences'));
    expect(writes).toHaveLength(2);
    expect(screen.getByText('No changes to save.')).toBeTruthy();
  });

  it('opens only a Telegram deep link, closing an unused window when the response is invalid', async () => {
    const close = vi.fn();
    const replace = vi.fn();
    vi.mocked(window.open).mockReturnValue({ close, location: { replace } } as unknown as Window);
    serve(() => fixture, () => ({ ok: true, url: 'https://example.invalid/?start=forged' }));
    render(<OnboardingChannels onContinue={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Telegram' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(close).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('sends only a market-read preference on a tap and shows the previous state after a failed save', async () => {
    serve(() => ({ ...fixture, channels: [verified], marketReads: { on: true } }), () => ({ ok: false }));
    render(<PushNotificationSetup />);
    fireEvent.click(await screen.findByRole('button', { name: /^Telegram/ }));
    const toggle = screen.getByRole('switch', { name: 'Morning and evening read' });
    fireEvent.click(toggle);
    await screen.findByRole('alert');
    expect(writes).toEqual([{ path: '/api/preferences', method: 'PUT', body: { marketReads: { on: false } } }]);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('link', { name: 'Message times' }).getAttribute('href')).toBe('/account/schedule');
  });

  it('never says a saved but unverified WhatsApp destination is on', async () => {
    serve(() => fixture, () => ({ ok: true, verification: { verified: false, message: 'No delivery yet' } }));
    render(<PushNotificationSetup />);
    await screen.findByRole('switch', { name: 'Alerts' });
    fireEvent.click(button(/^WhatsApp/));
    fireEvent.change(screen.getByLabelText('WhatsApp number'), { target: { value: '+61000000000' } });
    expect(writes).toEqual([]);
    fireEvent.click(button('Save and verify'));
    expect(await screen.findByText('No delivery yet')).toBeTruthy();
    expect(place('WhatsApp').textContent).toBe('WhatsAppUnverified');
    // The place nobody set up says Off, not nothing.
    expect(place('Slack').textContent).toBe('SlackOff');
    expect(writes).toEqual([{ path: '/api/notifications', method: 'POST', body: { channelType: 'whatsapp', destination: '+61000000000' } }]);
  });

  it('subscribes only on a tap and unsubscribes only this device without saving other settings', async () => {
    const sub = { endpoint: 'https://example.invalid/sub', unsubscribe: vi.fn(async () => true), toJSON: () => ({ endpoint: 'https://example.invalid/sub' }) };
    vi.mocked(subscribeToPush).mockResolvedValue(sub as unknown as PushSubscription);
    vi.mocked(getExistingPushSubscription).mockResolvedValue(sub as unknown as PushSubscription);
    serve(() => fixture);
    render(<PushNotificationSetup />);
    const toggle = await screen.findByRole('switch', { name: 'This phone' });
    expect(writes).toEqual([]);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(writes).toEqual([
      { path: '/api/push/subscribe', method: 'POST', body: { subscription: sub.toJSON(), platform: 'pwa' } },
      { path: '/api/push/unsubscribe', method: 'POST', body: { endpoint: sub.endpoint } },
    ]);
    expect(sub.unsubscribe).toHaveBeenCalledOnce();
  });

  it('never draws the phone switch as one this browser cannot use before it has looked', async () => {
    serve(() => fixture);
    // Runs straight after each drawing, which is when a quick tap lands.
    const drawn = new Set<string>();
    const watch = new MutationObserver(() => {
      const toggle = document.querySelector('[role="switch"][aria-label="This phone"]');
      if (toggle) drawn.add(toggle.getAttribute('aria-disabled') === 'true' ? 'blocked' : 'ready');
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true });
    render(<PushNotificationSetup />);
    await screen.findByRole('switch', { name: 'This phone' });
    await waitFor(() => expect(drawn.size).toBeGreaterThan(0));
    watch.disconnect();
    expect([...drawn]).toEqual(['ready']);
    expect(screen.queryByText('This browser cannot receive push notifications.')).toBeNull();
  });

  it('labels each delivery option once and loads the bundled brand artwork', async () => {
    serve(() => ({ ...fixture, channels: [verified] }));
    render(<PushNotificationSetup />);
    await screen.findByRole('button', { name: /^Telegram/ });
    const channels = screen.getByRole('region', { name: 'Send to' });
    for (const brand of ['Telegram', 'WhatsApp', 'Slack']) {
      const logo = within(channels).getByText(brand).closest('li')?.querySelector('img');
      expect(logo?.getAttribute('src')).toBe(`/logos/${brand.toLowerCase()}.svg`);
      expect(logo?.getAttribute('alt')).toBe('');
    }
    expect(writes).toEqual([]);
  });

  it('keeps every choice when a save does not go through, and sends the same ones on Try again', async () => {
    let up = false;
    serve(() => ({ ...fixture, channels: [verified] }), () => ({ ok: up }));
    render(<PushNotificationSetup />);
    const levels = await screen.findByRole('switch', { name: 'Price levels I set' });
    const before = levels.getAttribute('aria-checked');
    fireEvent.click(levels);
    fireEvent.click(button('Save preferences'));
    const words = (await screen.findByRole('alert')).textContent;
    expect(words).toContain('Not saved');
    expect(words?.replaceAll('\u00a0', ' ')).toContain('Check your connection and try again.');
    expect(screen.getByText('Nothing was changed.')).toBeTruthy();
    expect(levels.getAttribute('aria-checked')).not.toBe(before);

    up = true;
    fireEvent.click(button('Try again'));
    await screen.findByText('Preferences saved.');
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(screen.queryByText('Nothing was changed.')).toBeNull();
    expect(button('Save preferences')).toBeTruthy();
  });

  it('renders the actual voice preview in a sheet and saves one selection without a channel write', async () => {
    serve(() => ({ ...fixture, voiceFirstName: 'Kay' }));
    render(<PushNotificationSetup />);
    await screen.findByRole('switch', { name: 'Alerts' });
    fireEvent.click(button(/^Voice/));
    const sheet = screen.getByRole('dialog', { name: 'Voice' });
    expect(within(sheet).getAllByRole('radio')).toHaveLength(4);
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Coach' }));
    expect(sheet.textContent).toContain('Score 78/100 (+6)');
    expect(sheet.textContent).toContain('Kay, worth a look');
    fireEvent.click(button('Done'));
    expect(writes).toEqual([]);
    fireEvent.click(button('Save preferences'));
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toMatchObject({ preferences: { voice: 'coach' } });
  });
});
