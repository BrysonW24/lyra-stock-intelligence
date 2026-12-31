/** A close exactly on the reader's level has reached it: the message never says it went past. */
import { expect, it } from 'vitest';
import { buildTelegramTextForEvent } from '../telegram-templates';
import type { NotificationEvent } from '../types';

const card = (side: 'above' | 'below', price: number) => {
  const event: NotificationEvent = {
    id: 'e1', type: 'watchlist_price_move', severity: 'medium', userId: 'u1', title: 'TXN: your level', body: 'TXN', triggerReason: 'TXN', evidenceRefs: [],
    relatedEntityType: 'symbol', relatedEntityId: 'TXN', url: '/watchlist', relevanceScore: 95, dedupeKey: `reader_level:TXN:${side}:170.00:2026-12-14`,
    idempotencyKey: 'i1', createdAt: '2026-12-14T21:45:00.000Z', payload: { target_price: 170, current_price: price, candle_time: '2026-12-14T20:30:00+00:00' },
  };
  return buildTelegramTextForEvent(event).split('\n')[0];
};

it.each([
  ['below', 170, '<b>Fell to your US$170 level</b>'],
  ['above', 170, '<b>Rose to your US$170 level</b>'],
  ['below', 169.99, '<b>Fell below your US$170 level</b>'],
  ['above', 170.01, '<b>Rose above your US$170 level</b>'],
] as const)('%s at %s', (side, price, heading) => {
  expect(card(side, price)).toBe(heading);
});
