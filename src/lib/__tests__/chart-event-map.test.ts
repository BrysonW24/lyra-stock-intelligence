import { expect, it } from 'vitest';
import { chartEventMap } from '@/lib/chart-event-map';
const sourceUrl = 'https://issuer.example.test/news/event';
const sessions = ['2026-12-23', '2026-12-24', '2026-12-28'];
it('places before close on the exact dated bar', () => {
  expect(chartEventMap(sessions, { eventDate: '2026-12-24', timing: 'before-close', sourceUrl })?.barIndex).toBe(1);
  expect(chartEventMap(sessions, { eventDate: '2026-12-25', timing: 'before-close', sourceUrl })).toBeNull();
});
it('requires an explicit next session and its bar after close', () => {
  const event = { eventDate: '2026-12-24', timing: 'after-close' as const, nextSession: '2026-12-28', sourceUrl };
  expect(chartEventMap(sessions, event)?.barIndex).toBe(2);
  expect(chartEventMap(sessions.slice(0, 2), event)).toBeNull();
  expect(chartEventMap(sessions, { ...event, nextSession: '2026-12-24' })).toBeNull();
});
it('rejects conflicting or unsupported evidence', () => {
  expect(chartEventMap(sessions, { eventDate: '2026-12-24', timing: 'before-close', sourceUrl: '' })).toBeNull();
  expect(chartEventMap(sessions, { eventDate: '2026-12-25', timing: 'after-close', nextSession: '2026-12-24', sourceUrl })).toBeNull();
  expect(chartEventMap(['2026-12-24', '2026-12-23'], { eventDate: '2026-12-24', timing: 'before-close', sourceUrl })).toBeNull();
});
