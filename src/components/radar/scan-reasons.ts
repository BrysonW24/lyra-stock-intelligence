import type { Reason } from '@/components/ScreenKit';
import { isStoredRead } from '@/lib/bar-basis';
import { formatNumber } from '@/lib/format';
import { RSI_BAND } from '@/lib/reading-words';
import { isKnown } from '@/lib/score-words';
import { figuresShown, type TickerPageMode } from '@/lib/ticker-screen';
import { nearLowWords, volumeReason } from '@/lib/watch-reasons';
import type { SignalRow } from '@/types/scanner';

/**
 * Why a name sits where it does on Today's scan, as explore-radar-v3.html draws under each row: the engine's own
 * readings in words, each by the same test as the list's filters and the opened name's parts, in the drawing's
 * order. The row draws the first three. Nothing is scored or decided here.
 *
 * Only for a row read on daily bars: a row kept from the hourly scan counts hours, so "60-day" and "200-day"
 * would not be true of it (bar-basis.ts), and it gets none. Nor does an example whose figures are not shown.
 * While a session is open the readings are the last finished day's; no reason says "now".
 */
export function scanReasons(signal: SignalRow, mode: TickerPageMode, solo: boolean): Reason[] {
  if (!figuresShown(signal, mode) || isStoredRead(signal, solo)) return [];
  const reasons: Reason[] = [];
  if (isKnown(signal.rsi) && signal.rsi >= RSI_BAND.low && signal.rsi <= RSI_BAND.high) reasons.push(`Selling has eased, RSI ${formatNumber(signal.rsi, 0)}`);
  const volume = volumeReason(signal);
  if (volume) reasons.push(volume);
  const low = nearLowWords(signal);
  if (low) reasons.push(low);
  if (isKnown(signal.histDelta) && signal.histDelta > 0) reasons.push('Momentum turning up');
  if (isKnown(signal.priceVsSma200) && signal.priceVsSma200 >= 0) reasons.push({ short: 'Above its 200-day line', long: 'Above its 200-day average' });
  return reasons;
}
