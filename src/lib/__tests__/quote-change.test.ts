import { describe, expect, it } from 'vitest';
import { nameDays } from '@/lib/circle/briefing-edition';
import { quoteChange } from '@/lib/quote-change';
import { moveOf } from '@/lib/trading/paper-try';
import { demoDashboardData } from '@/lib/demo-data';

describe('Goal and practice session changes', () => {
  const scan = (day: string, close: number) => ({ symbol: 'NWR', candle_time: `${day}T20:30:00Z`, signal_status: 'strong_setup', raw_payload: { close } });
  it.each([
    [80, 81, 80, '+1.3%', '+1.3%', 'up'],
    [80, 79, 80, '-1.3%', '-1.3%', 'down'],
    [84.11, 84.10, 84.11, '0.0%', '0.0%', 'flat'],
    [84.10, 84.10, 84.10, '0.0%', '0.0%', 'flat'],
    [83.19, 84.10, 83.19, '+1.1%', '+1.1%', 'up'],
    [83.19, 84.10, 83.76, '+1.1%', '+0.4%', 'up'],
  ] as const)('compares a scan from %s to %s with the ticket prior close %s', (prior, close, refreshedPrior, card, ticket, tone) => {
    const { days } = nameDays([scan('2026-12-23', close)], [scan('2026-12-22', prior)]);
    expect(quoteChange(days.get('NWR')?.change)?.text).toBe(card);
    const priceChange1d = ((close - refreshedPrior) / refreshedPrior) * 100;
    const row = { ...demoDashboardData.signals[0]!, symbol: 'NWR', close, priceChange1d, sample: false, priceDay: '2026-12-23', priceFinal: true };
    expect(moveOf(row, new Date('2026-12-23T22:00:00Z'))).toEqual({ text: `${ticket} on Wednesday`, tone });
  });

  it('keeps missing moves distinct from a measured zero', () => {
    expect(quoteChange(null)).toBeNull();
    expect(quoteChange(NaN)).toBeNull();
    expect(quoteChange(0)).toEqual({ text: '0.0%', tone: 'flat' });
  });
});
