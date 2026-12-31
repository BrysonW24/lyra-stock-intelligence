import { afterEach, expect, it, vi } from 'vitest';
import { buildWorldSnapshot, type DailyBars } from '@/lib/world/compute';
import type { DeliveryRecord } from '@/lib/notifications/types';
import { CHECK_IN_TEXT } from '../ui';
import { sendCircleRead } from '@/lib/circle/broadcast';
import { CircleStore, type CircleMember } from '@/lib/circle/store';
import { fakeRedis } from '@/lib/circle/__tests__/fake-redis';

const NOW = Date.parse('2026-12-08T22:00:00Z');
const member = (): CircleMember => ({ chatId: '1', name: 'Reader', role: 'member', joinedAt: '2026-11-01T00:00:00Z', topics: [], holdings: ['NVDA'], reads: { morning: true, evening: true }, paused: false, checkIn: null });
function board() {
  const start = Date.parse('2026-07-01T01:00:00Z') / 1000;
  const bars: DailyBars = { closes: Array.from({ length: 70 }, () => 100), times: Array.from({ length: 70 }, (_, i) => start + i * 86_400), timezone: 'Asia/Tokyo', period: null };
  return buildWorldSnapshot(new Map(['^N225', '^KS11', '^HSI', '000001.SS', '^TWII', '2330.TW', '005930.KS', '000660.KS', '8035.T', '6857.T', '0700.HK', '^STOXX', '^GDAXI', '^FTSE', 'ASML.AS', 'SAP.DE', '^GSPC', '^NDX', '^SOX', 'XLK', '^AXJO', '^VIX'].map(symbol => [symbol, bars])), NOW);
}
afterEach(() => vi.unstubAllEnvs());
for (const cue of [true, false]) it.each(['active', 'after claim', 'after first send'])(
  `checks STOP %s before ${cue ? 'cue' : 'check-in'}`, async phase => {
  const stopped = phase === 'after claim';
  vi.stubEnv('CUES_ENABLED', '1');
  vi.stubEnv('CHECK_IN_ENABLED', '1');
  const store = new CircleStore(fakeRedis().redis);
  await store.saveMember({ ...member(), checkIn: cue ? { at: '2026-12-01T00:00:00Z', ticks: ['look'] } : null });
  const original = store.claimOnce.bind(store);
  vi.spyOn(store, 'claimOnce').mockImplementation(async (key, ttl) => {
    const claimed = await original(key, ttl);
    if (stopped && key.startsWith('read:') && claimed) await store.saveMember({ ...(await store.getMember('1'))!, paused: true });
    return claimed;
  });
  const sent: string[] = [];
  await sendCircleRead('morning', NOW, {
    store, destinationSlots: { reserve: async () => 'ticket', release: async () => {} },
    send: async (_chat, text) => {
      sent.push(text);
      if (phase === 'after first send') await store.saveMember({ ...(await store.getMember('1'))!, paused: true });
      return { status: 'sent' } as DeliveryRecord;
    },
    snapshot: async () => board(), headlines: async () => [], ipos: async () => [], holdings: async () => [],
    circleOn: true, groupChatId: null, updatesUrl: 'https://example.test/updates',
    cues: { events: async () => [{ symbol: 'NVDA', headline: 'Nvidia filed', date: '2026-12-09', url: 'https://example.test/nvda' }] },
  });
  expect(sent.some(text => text.includes('News on a name you hold'))).toBe(cue && phase === 'active');
  expect(sent.includes(CHECK_IN_TEXT)).toBe(!cue && phase === 'active');
  expect(sent).toHaveLength(stopped ? 0 : phase === 'active' ? 2 : 1);
  expect((await store.getMember('1'))!.paused).toBe(phase !== 'active');
});
