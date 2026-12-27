// @vitest-environment jsdom
/**
 * The week on Messages (account-messages-v3.html): a mark for each message at the hour it went, from the list under it.
 * Every time here is written on the reader's own clock, as the line reads it, so the zone of the machine changes nothing.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MessageWeek, weekOf } from '@/components/account/MessageWeek';
import type { SentMessage } from '@/lib/messaging/centre';

afterEach(cleanup);

const NOW = new Date(2026, 11, 24, 10, 0);
const on = (day: number, hour = 0, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const sent = (id: string, at: string, more: Partial<SentMessage> = {}): SentMessage => ({
  id, at, title: id, body: 'b', why: 'rule - a theme alert', detail: null, outcome: 'sent', channels: ['telegram'], opened: false, ...more,
});
const read = 'schedule - your morning and evening read';
const places = (messages: SentMessage[]) => weekOf(messages, undefined, NOW)?.marks.map(({ id, at }) => [id, Number((at * 100).toFixed(1))]) ?? null;

describe('where each message is on the line', () => {
  it('runs from the start of the day six days ago to the end of today', () => {
    expect(places([sent('today', on(24, 8, 12)), sent('middle', on(21, 12)), sent('first', on(18))])).toEqual([['first', 0], ['middle', 50], ['today', 90.6]]);
  });

  it('leaves out what is older, and draws no line for a week with nothing in it', () => {
    expect(places([sent('today', on(24, 8)), sent('old', on(17, 23, 59))])).toEqual([['today', 90.5]]);
    expect(places([sent('old', on(17, 23, 59))])).toBeNull();
    expect(places([])).toBeNull();
  });

  it('puts a message that waited at the hour it was let go, and leaves out one still waiting', () => {
    expect(places([sent('late', on(20, 23, 40), { heldTo: on(21, 12) }), sent('waiting', on(23, 23), { outcome: 'waiting', channels: [] })])).toEqual([['late', 50]]);
  });
});

describe('the card', () => {
  const show = (messages: SentMessage[], oldest?: string) => {
    render(<MessageWeek week={weekOf(messages, oldest, NOW)!} />);
    return screen.getByRole('region', { name: 'This week' });
  };

  it('counts what it draws, by kind, and says the same aloud', () => {
    const card = show([sent('a', on(24, 8)), sent('b', on(23, 9)), sent('c', on(22, 7), { why: read }), sent('d', on(21, 7), { why: read }), sent('e', on(20, 7), { why: read }), sent('f', on(19, 7), { why: 'you asked for a test message' })]);
    expect(card.textContent).toContain('6 messages, each on the hour it was sent');
    expect(within(card).getByRole('img').getAttribute('aria-label')).toBe('6 messages from 18 Dec to today: 2 alerts, 3 scheduled, 1 test');
    expect(within(card).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Alert2', 'Scheduled3', 'Test1']);
    expect(card.querySelectorAll('[data-date-dot]')).toHaveLength(6);
    for (const day of ['18 Dec', '21 Dec', 'Today']) expect(within(card).getByText(day)).toBeTruthy();
  });

  it('names only the kinds it draws', () => {
    expect(within(show([sent('a', on(24, 8))])).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Alert1']);
  });

  it('says it is the newest ones when the list stopped inside the week, and not when it goes further back', () => {
    expect(show([sent('a', on(24, 8)), sent('b', on(23, 8))], on(22, 6)).textContent).toContain('The newest 2 messages, each on the hour it was sent');
    cleanup();
    expect(show([sent('a', on(24, 8)), sent('b', on(23, 8))], on(10)).textContent).not.toContain('newest');
  });
});
