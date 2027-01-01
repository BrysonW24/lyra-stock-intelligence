'use client';

import type { ReactNode } from 'react';
import { HeadlineFigure } from '@/components/ScreenKit';
import { Spark } from '@/components/ScreenKitCharts';
import { SKELETON } from '@/components/phone/Figure';
import { ClosesNotRead, useCloses } from '@/components/radar/OpenedPrice';
import { previousSessionClose } from '@/components/radar/finished-closes';
import { PRICE_RISK } from '@/components/smallcaps/price-risk';
import { formatSharePrice } from '@/lib/format';
import { withWeekday } from '@/lib/local-day';
import { pointsWithin } from '@/lib/price-range';
import { formatMove, moveSide } from '@/lib/updates/flat-band';

/** The close Lyra's once-a-day read stored for a company outside the scan. */
export type StoredClose = { close: number; currency: string; day: string };

/**
 * The first card of a small company opened (explore-small-caps-v3.html, frame 3): its last close, that day's move in
 * money and percent, and its last 30 days as a small line. Public closes, asked for by ticker alone. A stored close
 * shows at once, and stays when the closes cannot be read or are older than it.
 */
export function SmallCapPrice({ symbol, stored }: { symbol: string; stored?: StoredClose }) {
  const closes = useCloses(symbol, true);
  const points = closes.kind === 'read' ? closes.series.points : [];
  const last = points.at(-1);
  if (closes.kind === 'read' && last && (!stored || last.date >= stored.day)) {
    const before = previousSessionClose(closes.series);
    const change = before ? last.value - before.value : null;
    const percent = before ? (last.value / before.value - 1) * 100 : null;
    const month = pointsWithin(points, 30).map((point) => point.value);
    const money = (value: number) => formatSharePrice(value, closes.series.currency);
    // A change that prints as nought has no sign, as its percent has none.
    const sign = change === null || money(Math.abs(change)) === money(0) ? '' : change < 0 ? '-' : '+';
    return (
      priceBox(<>
        <HeadlineFigure
          label="Last close"
          value={money(last.value)}
          lines={change === null || percent === null ? [] : [{ figure: `${sign}${money(Math.abs(change))} (${formatMove(percent)})`, tone: moveSide(percent) }]}
          note={`${withWeekday(last.date)}${month.length > 1 ? ' · 30-day line' : ''}`}
        />
        <Spark card values={month} />
      </>, 'Daily closes: Yahoo Finance')
    );
  }
  if (stored) {
    return (
      priceBox(
        <HeadlineFigure label="Last close" value={formatSharePrice(stored.close, stored.currency)} note={withWeekday(stored.day)} />,
      )
    );
  }
  if (closes.kind === 'reading') {
    return (
      <section aria-label="Price" aria-busy className="terminal-panel rounded-panel p-[16px]">
        <span className="sr-only">Reading the price</span>
        <span aria-hidden data-skeleton className={`block h-[96px] ${SKELETON}`} />
      </section>
    );
  }
  return <section aria-label="Price"><ClosesNotRead again={closes.kind === 'failed' ? closes.again : undefined} line="The price could not be read just now." /></section>;
}

/** Called, not mounted: the card is then the same element in every state, and keeps focus when a reader tries again. */
function priceBox(children: ReactNode, source?: string) {
  return (
    <section aria-label="Price" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      {/* With a line, the price and its line: at larger text the line goes under the price. */}
      <div data-name-row={source ? '' : undefined} className="flex items-end justify-between gap-[12px]">{children}</div>
      <div className="text-small text-ink-3">
        {source ? <p data-price-source>{source}</p> : null}
        {PRICE_RISK.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
    </section>
  );
}
