// @vitest-environment jsdom
/** The example on the Telegram card is the message itself: the bot's own builder writes it, and the two are compared. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { telegramCard } from '@/lib/notifications/telegram-cards';
import type { NotificationEvent } from '@/lib/notifications/types';
import { TelegramSample } from '../TelegramCard';

afterEach(cleanup);

const crossed: NotificationEvent = {
  id: 'e1',
  type: 'watchlist_price_move',
  severity: 'medium',
  userId: 'u1',
  triggerReason: 'TXN closed the hour below your level.',
  title: 'TXN: your level',
  body: 'TXN closed the hour below your level.',
  evidenceRefs: [],
  relatedEntityType: 'symbol',
  relatedEntityId: 'TXN',
  url: '/watchlist',
  relevanceScore: 95,
  dedupeKey: 'reader_level:TXN:below:170.00:2026-12-23',
  idempotencyKey: 'i1',
  createdAt: '2026-12-23T21:45:00.000Z',
  // 3:30pm in New York on Wednesday 23 December.
  payload: { target_price: 170, current_price: 168.4, target_price_set_at: '2026-12-02T03:00:00Z', candle_time: '2026-12-23T20:30:00+00:00' },
};

it('says what the bot says, line for line', () => {
  render(<TelegramSample />);
  const shown = screen.getByRole('group', { name: 'Example message' }).lastElementChild!.textContent!.split('\n');
  // Read as Telegram reads it, tags and all, so only the words are compared.
  const sent = new DOMParser().parseFromString(telegramCard(crossed)!.body, 'text/html').body.textContent!.split('\n').filter(Boolean);
  expect(shown).toHaveLength(3);
  expect(shown).toEqual(sent.slice(0, 3));
});
