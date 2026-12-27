// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';
import { TELEGRAM_OFFER_KEY, TelegramOffer } from '@/components/simple/TelegramOffer';
import type { AlertStatusWord } from '@/lib/alert-status';

vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));

beforeEach(() => installMemoryStorage());
afterEach(cleanup);

describe('Get Lyra on Telegram on Home', () => {
  it('offers the existing connect page with the primary button', () => {
    render(<TelegramOffer connected={false} />);
    const connect = screen.getByRole('link', { name: 'Connect Telegram' });
    expect(connect.getAttribute('href')).toBe('/account/notifications');
    expect(connect.className).toContain('lyra-brand-gradient');
    expect(screen.getByText('Free.')).toBeTruthy();
    expect(screen.getByText('Two taps in Telegram.')).toBeTruthy();
  });

  it('promises alerts on your names and shows the message it sends (telegram-connect-v3.html, frame 1)', () => {
    render(<TelegramOffer connected={false} />);
    const card = screen.getByRole('region', { name: 'Get Lyra on Telegram' });
    expect(within(card).getByText('Alerts on your names')).toBeTruthy();
    expect(card.textContent).not.toContain('summary each morning');
    // "Example" is printed over it: the company is real and the price is made up.
    expect(within(card).getByRole('group', { name: 'Example message' }).textContent).toBe('ExampleFell below your US$170 level\nTexas Instruments (TXN) · chips\n🔻 US$168.40 at the hourly close, Wed 23 Dec');
  });

  it('leaves the example out where Updates asks, and can defer the gradient to another primary action', () => {
    render(<TelegramOffer connected={false} sample={false} primary={false} />);
    expect(screen.queryByRole('group', { name: 'Example message' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Connect Telegram' }).className).not.toMatch(/gradient/);
  });

  it('offers no connection before the channel is known', () => {
    render(<TelegramOffer connected={null} />);
    expect(screen.queryByRole('link', { name: 'Connect Telegram' })).toBeNull();
  });

  it('the X hides it, and it stays hidden on this device', () => {
    const { unmount } = render(<TelegramOffer connected={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close: Get Lyra on Telegram' }));
    expect(screen.queryByText('Get Lyra on Telegram')).toBeNull();
    expect(window.localStorage.getItem(TELEGRAM_OFFER_KEY)).toBe('1');
    unmount();
    render(<TelegramOffer connected={false} />);
    expect(screen.queryByText('Get Lyra on Telegram')).toBeNull();
  });

  it('shows only confirmed preferences on Home and links to Manage without promising a send time', () => {
    render(<TelegramOffer connected summary={{ instant: true, daily: true, weekly: false, muted: true }} />);
    const card = screen.getByRole('region', { name: 'Telegram is on' });
    expect(screen.getByText('Messages are muted')).toBeTruthy();
    // Muted is not on: the head says so and carries no On tag.
    expect(card.firstElementChild!.textContent).toBe('Telegram is onMessages are muted');
    // The rows, in the drawing's order: the name, one line on what or when, and the value.
    const rows = within(card).getAllByRole('listitem');
    const parts = (row: HTMLElement) => [...row.firstElementChild!.children, row.lastElementChild!].map((part) => part.textContent);
    expect(rows.slice(0, 3).map(parts)).toEqual([
      ['Alerts on your names', 'Your levels and holdings', 'On'],
      ['Daily summary', 'Mornings, Tuesday to Saturday', 'On'],
      ['Weekly review', 'Saturday morning', 'Off'],
    ]);
    // Manage is the quiet button under the rows (frame 3), not a row of its own.
    expect(rows).toHaveLength(3);
    const manage = screen.getByRole('link', { name: 'Manage' });
    expect(manage.getAttribute('href')).toBe('/account/notifications');
    expect(manage.className).not.toMatch(/gradient/);
    expect(screen.queryByText('Connect Telegram')).toBeNull();
    expect(screen.queryByText(/Next summary/)).toBeNull();
    // No clock time anywhere on the card: the send moves with daylight saving.
    expect(card.textContent).not.toMatch(/\d\s*(am|pm)|\d:\d\d/i);
  });

  it('says what reaches you and marks it On when messages are not muted (frame 3)', () => {
    render(<TelegramOffer connected summary={{ instant: true, daily: true, weekly: true, muted: false }} />);
    expect(screen.getByRole('region', { name: 'Telegram is on' }).firstElementChild!.textContent).toBe('Telegram is onThis is what reaches youOn');
  });

  it("gives the header's word for the alerts, without saying Alerts twice", () => {
    const summary = { instant: true, daily: true, weekly: true, muted: false };
    const value = (alerts?: AlertStatusWord) => {
      const { container, unmount } = render(<TelegramOffer connected summary={{ ...summary, alerts }} />);
      const text = container.querySelector('li')!.lastElementChild!.textContent;
      unmount();
      return text;
    };
    expect([value('Alerts on'), value('Alerts off'), value('Briefs only'), value('Not set'), value()]).toEqual(['On', 'Off', 'Briefs only', 'Not set', 'On']);
  });

  it('hides the offer for a reader already connected', () => {
    render(<TelegramOffer connected />);
    expect(screen.queryByText('Get Lyra on Telegram')).toBeNull();
  });
});
