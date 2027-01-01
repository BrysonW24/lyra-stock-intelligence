// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MessageCentre } from '../MessageCentre';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const accounts = () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
};

describe('the message centre', () => {
  it('shows each message with why it came', async () => {
    accounts();
    const message = { id: 'a', at: '2026-12-07T09:00:00Z', title: 'Daily summary', body: 'b', why: 'schedule - your daily summary', detail: null, outcome: 'sent', channels: ['telegram'], opened: false };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages: [message] })));
    render(<MessageCentre />);
    expect((await screen.findByText('Why:')).parentElement?.textContent).toBe('Why: schedule - your daily summary.');
    // The row says the time, why it came and, for a screen reader, the channel its mark stands for.
    const row = screen.getByText('Daily summary').closest('summary') as HTMLElement;
    expect(row.querySelector('time')?.parentElement?.textContent).toMatch(/^\d{1,2}(:\d{2})?[ap]m \u00b7 Scheduled, Telegram$/i);
    expect(screen.getByText('Sent by Telegram.')).toBeTruthy();
  });

  it('says data unavailable on a failed read, not that there are no messages', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response('{"ok":false}', { status: 500 }));
    render(<MessageCentre />);
    expect(await screen.findByText('Messages: data unavailable')).toBeTruthy();
    expect(screen.getByRole('alert').textContent?.replaceAll('\u00a0', ' ')).toContain('Messages already sent are not lost.');
    expect(screen.queryByText('No messages yet')).toBeNull();
  });

  it('signed out, asks the reader to sign in and never says there are no messages, as it has not looked', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response('{"ok":false}', { status: 401 }));
    render(<MessageCentre />);
    expect(await screen.findByText('Sign in to see your messages.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(screen.queryByText('No messages yet')).toBeNull();
  });

  it('is honest in Solo', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    render(<MessageCentre />);
    expect(await screen.findByText('No messages yet')).toBeTruthy();
    expect(screen.queryByText(/Sign in/)).toBeNull();
  });

  it('says held or not delivered on the row, and how it went in full once opened', async () => {
    accounts();
    const base = { body: 'b', why: 'rule - a theme alert', detail: null, opened: false, at: '2026-12-07T09:00:00Z' };
    const messages = [
      { ...base, id: 'w', title: 'Held one', outcome: 'waiting', channels: [] },
      { ...base, id: 'f', title: 'Failed one', outcome: 'failed', channels: ['telegram'] },
      { ...base, id: 'u', title: 'Unsure one', outcome: 'unconfirmed', doubt: 'no_answer', channels: ['telegram'] },
      { ...base, id: 'o', title: 'Opened one', outcome: 'sent', channels: ['telegram', 'slack'], opened: true },
      { ...base, id: 'p', title: 'Phone one', outcome: 'sent', channels: ['push'] },
    ];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages })));
    render(<MessageCentre />);
    const line = (title: string) => screen.getByText(title).closest('summary')?.querySelector('time')?.parentElement?.textContent ?? '';
    await screen.findByText('Held one');
    // Two facts to a row: what happened to it takes the reason's place, and the reason is in the opened row.
    expect(line('Held one')).toMatch(/m, held$/);
    expect(line('Failed one')).toMatch(/^Not delivered \u00b7 \S+m, Telegram$/);
    expect(line('Unsure one')).toMatch(/^May not have arrived \u00b7 \S+m, Telegram$/);
    expect(line('Opened one')).toMatch(/m \u00b7 Your alerts, Telegram, Slack$/);
    expect(screen.getByText('Could not be delivered by Telegram.')).toBeTruthy();
    expect(line('Phone one')).toMatch(/m \u00b7 Your alerts, phone notification$/);
    expect(screen.getByText('Sent by phone notification.')).toBeTruthy();
    // One that is still waiting went nowhere, so it has no channel's mark. One sent two ways has both.
    const logos = (title: string) => [...screen.getByText(title).closest('summary')!.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    // In colour a mark says it went, so one that did not, or may not have, is grey.
    const marks = (title: string) => screen.getByText(title).closest('summary')!.querySelector('[data-marks]')?.getAttribute('data-marks') ?? null;
    expect(['Held one', 'Failed one', 'Unsure one', 'Opened one'].map(marks)).toEqual([null, 'grey', 'grey', 'colour']);
    expect(logos('Held one')).toEqual([]);
    expect(logos('Opened one')).toEqual(['/logos/telegram.svg', '/logos/slack.svg']);
    expect(screen.getByText('Not sent yet - waiting for quiet hours or your hourly limit.')).toBeTruthy();
    expect(screen.getByText('Sent by Telegram, Slack - opened.')).toBeTruthy();
    // Only the row Telegram refused offers the way to connect again.
    const row = (title: string) => screen.getByText(title).closest('li') as HTMLElement;
    expect(row('Failed one').querySelector('a[href="/telegram"]')?.textContent).toBe('Reconnect Telegram');
    expect(row('Held one').querySelector('a[href="/telegram"]')).toBeNull();
    expect(row('Opened one').querySelector('a[href="/telegram"]')).toBeNull();
    expect(row('Failed one').querySelector('a[href="/account/schedule"]')).toBeTruthy();
  });

  it('says when a message that waited was let go, and by what once it is opened', async () => {
    accounts();
    // The clock is the reader's own, so both ends are written on the same one.
    const at = new Date(2026, 11, 6, 23, 40).toISOString();
    const heldTo = new Date(2026, 11, 7, 7, 0).toISOString();
    const message = { id: 'h', at, heldTo, title: 'AMD above $150', body: 'b', why: 'rule - a theme alert', detail: null, outcome: 'sent', channels: ['telegram'], opened: false };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages: [message] })));
    render(<MessageCentre />);
    const row = (await screen.findByText('AMD above $150')).closest('details') as HTMLElement;
    expect(row.querySelector('time')?.parentElement?.textContent).toMatch(/^11:40pm, held to 7am, Telegram$/i);
    expect(row.textContent).toContain('Why: rule - a theme alert.');
    expect(row.textContent).toContain('Sent by Telegram.');
  });

  it('says a level the reader set is theirs', async () => {
    accounts();
    const message = { id: 'l', at: '2026-12-07T09:00:00Z', title: 'AMD crossed $150', body: 'b', why: 'rule - a price crossed a level you set', detail: null, outcome: 'sent', channels: ['telegram'], opened: false };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages: [message] })));
    render(<MessageCentre />);
    const row = (await screen.findByText('AMD crossed $150')).closest('summary') as HTMLElement;
    expect(row.textContent).toMatch(/\u00b7 Your level, Telegram$/);
  });

  it('opens a send in doubt to what the doubt is, that it was not sent again, and the way to reconnect', async () => {
    accounts();
    const base = { body: 'b', why: 'schedule - your morning and evening read', detail: null, opened: false, at: '2026-12-07T09:00:00Z', channels: ['telegram'] };
    const messages = [
      { ...base, id: 'u', title: 'Unsure one', outcome: 'unconfirmed', doubt: 'no_answer', notSentAgain: true },
      { ...base, id: 'n', title: 'Old one', outcome: 'unconfirmed', doubt: 'no_reason' },
    ];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages })));
    render(<MessageCentre />);
    const row = (title: string) => screen.getByText(title).closest('li') as HTMLElement;
    await screen.findByText('Unsure one');
    expect(row('Unsure one').textContent).toContain('May not have arrived: Telegram did not answer in time.');
    expect(row('Unsure one').textContent).toContain('It was not sent again.');
    expect(row('Unsure one').querySelector('a[href="/telegram"]')?.textContent).toBe('Reconnect Telegram');
    expect(row('Old one').querySelector('time')?.parentElement?.textContent).toMatch(/^No record that it arrived \u00b7 \S+m, Telegram$/);
    // Nothing is claimed about another try unless the record settles it.
    expect(row('Old one').textContent).not.toContain('It was not sent again.');
  });
});
