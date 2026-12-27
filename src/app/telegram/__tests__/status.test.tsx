// @vitest-environment jsdom
import { renderToString } from 'react-dom/server';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';
import type { SentMessage } from '@/lib/messaging/centre';
import { TelegramSetup } from '../TelegramSetup';

// The founder approved the /telegram design on 18 Dec ("Yes, build it"). Each state it draws, as the
// reader meets it. Nothing here reaches Telegram: every request is answered by this file.

const account = {
  ok: true,
  preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, dailyDigest: true },
  telegramConnect: true,
  channels: [] as unknown[],
  push: { configured: true, vapidPublicKey: 'fixture', activeSubscriptions: 0 },
};
const chat = { channel_type: 'telegram', destination: 'chat', is_active: true, is_verified: true, verified_at: '2026-12-01T00:00:00Z' };
const message = (over: Partial<SentMessage>): SentMessage => ({
  id: 'm1', at: '2026-12-17T07:02:00.000Z', title: '2 strong setups and 4 to watch today', body: 'Scanner today.', why: 'schedule - your daily summary',
  detail: null, outcome: 'sent', channels: ['telegram'], opened: false, ...over,
});

type Answer = { status?: number; body: unknown };
const requests: { path: string; method: string; body?: unknown }[] = [];

function serve(answers: Record<string, Answer | (() => Answer)>) {
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    requests.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const found = answers[`${method} ${path}`];
    if (!found) throw new Error(`unexpected ${method} ${path}`);
    const answer = typeof found === 'function' ? found() : found;
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
}

function open({ signedIn = true, solo = false, bot = 'lyra_test_bot' as string | null, hash = '' } = {}) {
  window.history.replaceState(null, '', '/telegram' + hash);
  return render(<TelegramSetup bot={bot} solo={solo} signedIn={signedIn} framed={signedIn} preview={<p>Example chat</p>} />);
}

beforeEach(() => {
  installMemoryStorage();
  vi.spyOn(window, 'open').mockReturnValue(null);
  requests.length = 0;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('signed in, not connected', () => {
  it('shows the Notifications card with its own words, above the guide', async () => {
    serve({ 'GET /api/notifications': { body: account } });
    open();
    const card = await screen.findByRole('region', { name: 'Get Lyra on Telegram' });
    // telegram-connect-v3.html, frame 1: the card promises alerts only, though this account has its daily summary on.
    expect(card.textContent).toContain('Alerts on your names');
    expect(card.textContent).not.toContain('summary each morning');
    expect(within(card).getByRole('button', { name: 'Connect Telegram' })).toBeTruthy();
    // Frame 16: where connecting stands, then the message it will send.
    expect(within(card).getByRole('list', { name: 'Where connecting stands' }).querySelector('[aria-current="step"]')?.textContent).toBe('Lyra');
    expect(within(card).getByRole('group', { name: 'Example message' }).textContent).toContain('Fell below your US$170 level');
    expect(card.textContent).toContain('Two taps in Telegram.');
    expect(card.textContent).not.toContain('The link lasts 10 minutes.');
    // The guide is still there, under the card.
    expect(screen.getByRole('navigation', { name: 'Setup type' })).toBeTruthy();
    expect(card.compareDocumentPosition(screen.getByRole('navigation', { name: 'Setup type' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(requests.map((r) => r.path)).toEqual(['/api/notifications']);
  });

  it('waits for Telegram with the 10-minute link, then says when it ran out', async () => {
    serve({
      'GET /api/notifications': { body: account },
      'POST /api/notifications/telegram/pair': () => ({ body: { ok: true, url: 'https://t.me/lyra_test_bot?start=pTEST', expiresAt: new Date(Date.now() + 400).toISOString() } }),
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Telegram' }));
    // Frame 12: the page waits, and says it will change by itself. The guide below has its own Open Telegram.
    const waiting = await screen.findByRole('region', { name: 'Connecting Telegram' });
    expect(within(waiting).getByRole('link', { name: 'Open Telegram' }).getAttribute('href')).toBe('https://t.me/lyra_test_bot?start=pTEST');
    expect(within(waiting).getByText('Open Telegram and press Start')).toBeTruthy();
    expect(within(waiting).getByText('This page updates by itself.')).toBeTruthy();
    expect(within(waiting).getByText('Only confirm if you started this connection.')).toBeTruthy();
    expect(within(waiting).getByRole('list', { name: 'Where connecting stands' }).querySelector('[aria-current="step"]')?.textContent).toBe('Telegram');
    // Frame 23: said at once, with the one button to start again.
    const ranOut = await screen.findByRole('alert', {}, { timeout: 2000 });
    expect(within(ranOut).getByText('That link has run out')).toBeTruthy();
    expect(within(ranOut).getByText('Links last 10 minutes.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Connecting Telegram' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Connect Telegram' })).toBeTruthy();
  });

  it('switches to connected by itself once Telegram confirms', async () => {
    let paired = false;
    serve({
      'GET /api/notifications': () => ({ body: { ...account, channels: paired ? [chat] : [] } }),
      'POST /api/notifications/telegram/pair': { body: { ok: true, url: 'https://t.me/lyra_test_bot?start=pTEST' } },
      'GET /api/messages': { body: { ok: true, messages: [] } },
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Telegram' }));
    await screen.findByRole('region', { name: 'Connecting Telegram' });
    paired = true;
    await waitFor(() => {
      fireEvent.focus(window);
      expect(screen.getByRole('region', { name: 'Telegram is on' })).toBeTruthy();
    });
    // Frame 20: back in Lyra, all three dots are filled over the card.
    expect(screen.getByRole('list', { name: 'Where connecting stands' }).querySelectorAll('[data-dot="reached"]')).toHaveLength(3);
  });

  const tapWith = async (answer: Answer) => {
    serve({ 'GET /api/notifications': { body: account }, 'POST /api/notifications/telegram/pair': answer });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Telegram' }));
  };

  it('keeps the button when one check failed, so another tap can work', async () => {
    await tapWith({ status: 503, body: { ok: false, error: 'Telegram could not be checked just now.' } });
    expect((await screen.findByRole('alert')).textContent).toBe('Could not open Telegram - please try again.');
    expect((screen.getByRole('button', { name: 'Connect Telegram' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText('Telegram is unavailable here')).toBeNull();
  });

  it('takes the button away only when the server says it cannot connect anyone', async () => {
    await tapWith({ status: 503, body: { ok: false, unavailable: true } });
    expect(await screen.findByText('Telegram is unavailable here')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect Telegram' })).toBeNull();
  });
});

/** The card's first line: its title, what it says, and its tag. */
const head = (card: HTMLElement) => card.firstElementChild!.textContent;

describe('connected', () => {
  it('says messages are muted, with no On tag, while a mute or a snooze runs', async () => {
    for (const quiet of [{ preferences: { ...account.preferences, alertMode: 'muted', muteAll: true } }, { preferences: { ...account.preferences, muteAll: true }, snoozedUntil: '2099-01-01T00:00:00Z' }]) {
      serve({ 'GET /api/notifications': { body: { ...account, ...quiet, channels: [chat] } }, 'GET /api/messages': { body: { ok: true, messages: [] } } });
      const page = open();
      expect(head(await screen.findByRole('region', { name: 'Telegram is on' }))).toBe('Telegram is onMessages are muted');
      page.unmount();
    }
  });

  it('shows what reaches the reader, marked On, over the controls from Notifications', async () => {
    serve({
      'GET /api/notifications': { body: { ...account, preferences: { ...account.preferences, perStockPings: true, weeklyDigest: false }, channels: [chat], marketReads: { on: true } } },
      'GET /api/messages': { body: { ok: true, messages: [message({})] } },
    });
    open({ hash: '#commands' });
    const card = await screen.findByRole('region', { name: 'Telegram is on' });
    expect(head(card)).toBe('Telegram is onThis is what reaches youOn');
    expect(within(card).getAllByRole('listitem').slice(0, 3).map((row) => [row.firstElementChild!.firstElementChild!.textContent, row.lastElementChild!.textContent])).toEqual([
      ['Alerts on your names', 'On'], ['Daily summary', 'On'], ['Weekly review', 'Off'],
    ]);
    expect(within(card).getByRole('link', { name: 'Manage' }).getAttribute('href')).toBe('/account/notifications');
    // The path is for the visit that connects, not for every visit after it.
    expect(screen.queryByRole('list', { name: 'Where connecting stands' })).toBeNull();
    expect(within(card).getByRole('switch', { name: 'Morning and evening read' }).getAttribute('aria-checked')).toBe('true');
    expect(within(card).getByRole('link', { name: 'Message times' }).getAttribute('href')).toBe('/account/schedule');
    expect(within(card).getByRole('button', { name: 'Reconnect Telegram' })).toBeTruthy();
    expect(card.textContent).toContain('You can also reply STOP in Telegram to disconnect.');
    await waitFor(() => expect(requests.map((r) => r.path)).toContain('/api/messages'));
    expect(within(card).queryByText('Not delivered')).toBeNull();
  });

  it('keeps Message times when reads cannot be sent to the account, with no read switch', async () => {
    for (const body of [{ ...account, channels: [chat] }, { ...account, channels: [chat], marketReads: { on: true }, briefingsOnly: true }]) {
      serve({
        'GET /api/notifications': { body },
        'GET /api/messages': { body: { ok: true, messages: [] } },
      });
      const page = open();
      const card = await screen.findByRole('region', { name: 'Telegram is on' });
      expect(within(card).getByRole('link', { name: 'Message times' }).getAttribute('href')).toBe('/account/schedule');
      expect(within(card).queryByRole('switch', { name: 'Morning and evening read' })).toBeNull();
      expect(within(card).getByRole('button', { name: 'Reconnect Telegram' })).toBeTruthy();
      page.unmount();
    }
  });

  it('saves only the read on a tap, and keeps the switch as it was when the save fails', async () => {
    serve({
      'GET /api/notifications': { body: { ...account, channels: [chat], marketReads: { on: true } } },
      'GET /api/messages': { body: { ok: true, messages: [] } },
      'PUT /api/preferences': { status: 500, body: { ok: false } },
    });
    open();
    const toggle = await screen.findByRole('switch', { name: 'Morning and evening read' });
    fireEvent.click(toggle);
    expect((await screen.findByRole('alert')).textContent).toBe('Could not change your read - please try again.');
    expect(requests.filter((r) => r.method === 'PUT')).toEqual([{ path: '/api/preferences', method: 'PUT', body: { marketReads: { on: false } } }]);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });
});

describe('a failed send', () => {
  it('says the newest Telegram message did not arrive, from the rows Messages shows', async () => {
    serve({
      'GET /api/notifications': { body: { ...account, channels: [chat] } },
      'GET /api/messages': { body: { ok: true, messages: [message({ outcome: 'failed' }), message({ id: 'm0', at: '2026-12-16T07:02:00.000Z' })] } },
    });
    open();
    const card = await screen.findByRole('region', { name: 'Telegram is on' });
    await within(card).findByText('Not delivered');
    expect(head(card)).toBe('Telegram is onThis is what reaches youNot delivered');
    const notice = within(card).getByRole('status');
    // The kit's notice keeps the last words of a line together, so compare with plain spaces.
    const words = (notice.textContent ?? '').replace(/\s+/g, ' ');
    expect(words).toContain('Your last message did not reach Telegram.');
    expect(words).toContain('2 strong setups and 4 to watch today, ');
    expect(words).toContain(': could not be delivered by Telegram.');
    expect(words).toContain('If you blocked Lyra or deleted the chat, reconnect to start again.');
    expect(within(card).getByRole('link', { name: 'See it in Messages' }).getAttribute('href')).toBe('/account/messages');
    expect(within(card).getByRole('button', { name: 'Reconnect Telegram' })).toBeTruthy();
  });

  it('does not call a message undelivered when Telegram never answered', async () => {
    serve({
      'GET /api/notifications': { body: { ...account, channels: [chat] } },
      'GET /api/messages': { body: { ok: true, messages: [message({ outcome: 'unconfirmed', doubt: 'no_answer' })] } },
    });
    open();
    const card = await screen.findByRole('region', { name: 'Telegram is on' });
    await within(card).findByText('Not confirmed');
    const words = (within(card).getByRole('status').textContent ?? '').replace(/\s+/g, ' ');
    expect(words).toContain('May not have arrived: Telegram did not answer in time.');
    expect(words).toContain('Open Telegram to see if it is there.');
    expect(card.textContent).not.toMatch(/Not delivered|did not reach|blocked/);
    expect(within(card).getByRole('link', { name: 'See it in Messages' })).toBeTruthy();
  });

  it('says nothing when a later message reached Telegram, or Messages cannot be read', async () => {
    serve({
      'GET /api/notifications': { body: { ...account, channels: [chat] } },
      'GET /api/messages': { body: { ok: true, messages: [message({ id: 'm2' }), message({ outcome: 'failed', at: '2026-12-16T07:02:00.000Z' })] } },
    });
    open();
    expect(head(await screen.findByRole('region', { name: 'Telegram is on' }))).toMatch(/On$/);
    await waitFor(() => expect(requests.map((r) => r.path)).toContain('/api/messages'));
    expect(screen.queryByText('Not delivered')).toBeNull();
    cleanup();

    serve({ 'GET /api/notifications': { body: { ...account, channels: [chat] } }, 'GET /api/messages': { status: 500, body: { ok: false } } });
    open();
    expect(head(await screen.findByRole('region', { name: 'Telegram is on' }))).toMatch(/On$/);
    await waitFor(() => expect(requests.filter((r) => r.path === '/api/messages')).toHaveLength(2));
    expect(screen.queryByText('Not delivered')).toBeNull();
  });
});

describe('one gradient a screen', () => {
  const gradients = () => [...document.querySelectorAll('a, button')].filter((el) => el.className.includes('lyra-brand-gradient')).map((el) => el.textContent?.trim());

  it('leaves the gradient to the card when signed in: Connect Telegram, with a quiet step button', async () => {
    serve({ 'GET /api/notifications': { body: account } });
    open();
    await screen.findByRole('button', { name: 'Connect Telegram' });
    expect(gradients()).toEqual(['Connect Telegram']);
    expect(screen.getByRole('link', { name: 'Open Telegram' }).getAttribute('href')).toBe('https://t.me/lyra_test_bot');
  });

  it('keeps the gradient on the step for a visitor with no session', () => {
    serve({});
    open({ signedIn: false });
    expect(gradients()).toEqual(['Open Telegram']);
  });

  it('gives it to Sign in when the session has ended, and to Create a free account on the Alerts tab in Solo', async () => {
    serve({ 'GET /api/notifications': { status: 401, body: { ok: false } } });
    open();
    await screen.findByRole('link', { name: 'Sign in' });
    expect(gradients()).toEqual(['Sign in']);
    cleanup();
    open({ signedIn: false, solo: true, bot: null, hash: '#alerts' });
    expect(gradients()).toEqual(['Create a free account']);
  });
});

describe('signed out, Solo and a failed read', () => {
  it('offers sign-in to a visitor with no session, without reading any account', () => {
    serve({});
    const { container } = open({ signedIn: false });
    // Frame 21.
    const card = screen.getByRole('region', { name: 'Get Lyra on Telegram' });
    expect(within(card).getByText('Sign in to connect it to your names')).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(requests).toEqual([]);
    // No app frame for a shared link: the page is its own main landmark.
    expect(container.querySelector('main')).toBeTruthy();
  });

  it('offers sign-in when the session has ended since the page loaded', async () => {
    serve({ 'GET /api/notifications': { status: 401, body: { ok: false } } });
    open();
    expect((await screen.findByRole('link', { name: 'Sign in' })).getAttribute('href')).toBe('/auth/login');
  });

  it('sends Solo to Lyra without saying an account is needed, and reads no account', () => {
    serve({});
    open({ signedIn: false, solo: true, bot: null });
    expect(screen.getByText('No notification delivery in Solo.')).toBeTruthy();
    expect(screen.getByText('Solo shows changes while Lyra is open.')).toBeTruthy();
    expect(screen.queryByText(/come from a Lyra account/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Continue on Lyra' }).getAttribute('href')).toBe('https://lyra.vivacityai.com.au/telegram');
    expect(screen.queryByRole('region', { name: 'Telegram alerts need an account' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Get Lyra on Telegram' })).toBeNull();
    expect(requests).toEqual([]);
  });

  it('says alerts need an account on the Alerts tab in Solo, with the way to make one (frame 22)', () => {
    serve({});
    open({ signedIn: false, solo: true, bot: null, hash: '#alerts' });
    const card = screen.getByRole('region', { name: 'Telegram alerts need an account' });
    expect(within(card).getByText('Solo sends no alerts')).toBeTruthy();
    // Under the tabs, so tapping Alerts does not push them down.
    expect(screen.getByRole('navigation', { name: 'Setup type' }).compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Create a free account' }).getAttribute('href')).toBe('https://lyra.vivacityai.com.au/auth/signup');
    expect(requests).toEqual([]);
  });

  it('says Telegram is unavailable when this server has no bot, with nothing to press', async () => {
    // Frame 24.
    serve({ 'GET /api/notifications': { body: { ...account, telegramConnect: false } } });
    open();
    expect(await screen.findByText('Telegram is unavailable here')).toBeTruthy();
    expect(screen.getByText('Nothing to do on your side.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect Telegram' })).toBeNull();
  });

  it('says when the connection could not be read, instead of offering to connect', async () => {
    serve({ 'GET /api/notifications': { status: 500, body: { ok: false } } });
    open();
    expect((await screen.findByRole('alert')).textContent?.replace(/\s+/g, ' ')).toContain('Your notification settings could not be loaded.');
    expect(screen.queryByRole('button', { name: 'Connect Telegram' })).toBeNull();
  });
});

describe('the opening line', () => {
  it('speaks to a signed-in reader as someone with an account', async () => {
    serve({ 'GET /api/notifications': { body: account } });
    open();
    expect(screen.getByText('Get your Lyra messages in a private chat.')).toBeTruthy();
    expect(screen.queryByText(/without a Lyra account/)).toBeNull();
    await screen.findByRole('button', { name: 'Connect Telegram' });
  });

  it('keeps the guest line, on the plain page and in Solo', () => {
    serve({});
    open({ signedIn: false });
    expect(screen.getByText('Get market updates in a private chat without a Lyra account.')).toBeTruthy();
    cleanup();
    open({ signedIn: false, solo: true, bot: null });
    expect(screen.getByText('Get market updates in a private chat without a Lyra account.')).toBeTruthy();
  });
});

describe('the page around the card', () => {
  it('draws the example beside the guide, never on an invite, and lets the app frame own the main landmark', async () => {
    serve({ 'GET /api/notifications': { body: account } });
    const { container } = open();
    expect(screen.getByText('Example chat').closest('aside')).toBeTruthy();
    expect(container.querySelector('main')).toBeNull();
    await screen.findByRole('button', { name: 'Connect Telegram' });
    cleanup();

    const ticket = 'g1_' + (Math.floor(Date.now() / 1000) + 600) + '_' + 'c'.repeat(32);
    open({ signedIn: false, hash: '#join=' + ticket });
    expect(screen.queryByText('Example chat')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Get Lyra on Telegram' })).toBeNull();
  });
});

it('reserves the guide column before checking the link without revealing a preview', () => {
  const host = document.createElement('div');
  host.innerHTML = renderToString(<TelegramSetup bot="example_bot" solo={false} preview={<p>Example message</p>} />);
  expect(host.querySelector('main > div')?.classList.contains('lg:grid')).toBe(true);
  expect(host.textContent).toContain('Opening setup');
  expect(host.querySelector('aside')).toBeNull();
  expect(host.querySelector('a[href^="https://t.me/"]')).toBeNull();
});
