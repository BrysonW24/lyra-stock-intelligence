import { useState } from 'react';
import { LocalTime } from '@/components/LocalTime';
import { levelCheck } from '@/lib/level-check';
import { exchangeOf } from '@/lib/market-calendar';

/**
 * The last hourly close read against a price level and the next one, on which market, and whose prices: one fact to a
 * line. "Read" and not "checked": with the hour before it missing, the scan makes no call on a close.
 */
export function LevelChecked({ symbol, barAt, setAt }: { symbol: string; barAt?: string | null; setAt?: string | null }) {
  // Drawn only once the sheet is open, so there is no server paint for this clock to disagree with.
  const [now] = useState(() => Date.now());
  const check = levelCheck({ symbol, barAt, setAt }, now);
  return (
    <li data-level-checked className="pt-1.5 text-xs text-ink-3">
      <span className="block">{!check ? 'The last close read is not known' : check.last ? <>Last close read: <LocalTime iso={check.last} /></> : 'No close read since you set it'}</span>
      {check?.next ? <span className="block">{check.due ? 'Not read yet: ' : 'Next close: '}<LocalTime iso={check.next} /></span> : null}
      <span className="block">{exchangeOf(symbol) === 'ASX' ? 'ASX' : 'US market'} hours · Prices: Yahoo Finance</span>
    </li>
  );
}
