'use client';

import { HeadlineFigure } from '@/components/ScreenKit';
import { PriceChart } from '@/components/ScreenKitPrice';
import { LEAST_CLOSES, closesSoFar, type ListingRun } from '@/components/ipos/listing-run';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { useListingRuns } from '@/components/ipos/useListingRuns';
import { SKELETON } from '@/components/phone/Figure';
import { footDay } from '@/components/radar/OpenedPrice';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { formatSharePrice } from '@/lib/format';
import { withWeekday } from '@/lib/local-day';
import { formatMove, moveSide } from '@/lib/updates/flat-band';

/**
 * The first card of a listing opened (explore-ipos-v3.html, frame 2): its change since its first close over a dated
 * chart from that day, with that close as a dashed line. `listed` is the calendar's day in words ("Listed 19 Nov 2026"),
 * which stands on its own while the closes are read and when there are none.
 */
export function ListingPriceCard({ symbol, listed, run, status, again }: { symbol: string; listed: string; run?: ListingRun; status: 'reading' | 'failed' | 'read'; /** On the listing's own page: asks for its closes once more. */ again?: () => void }) {
  if (!run) {
    if (status === 'reading') {
      return (
        <section aria-label="Since listing" aria-busy className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
          <p className="text-sub text-ink-2">{listed}</p>
          <span className="sr-only">Reading the daily closes</span>
          <span aria-hidden data-skeleton className={`block h-[260px] ${SKELETON}`} />
        </section>
      );
    }
    return (
      <div className="text-sub text-ink-2">
        <p>{listed}</p>
        <p>{status === 'failed' ? 'Its daily closes could not be read just now.' : 'Lyra cannot measure it from its listing day.'}</p>
        <RetryPrices again={again} />
      </div>
    );
  }
  const { currency, points, move } = run;
  const [first, last] = [points[0]!, points.at(-1)!];
  const money = (value: number) => formatSharePrice(value, currency);
  const values = points.map((point) => point.value);
  const marks = priceMarks(Math.min(...values), Math.max(...values));
  const middle = points[Math.floor((points.length - 1) / 2)]!;
  const start = `first close ${money(first.value)}`;
  return (
    <section aria-label="Since listing" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      {move === null ? (
        <HeadlineFigure label="First close" value={money(first.value)} change={withWeekday(first.date)} note={listed} />
      ) : (
        <HeadlineFigure label="Since its first close" value={formatMove(move)} valueTone={moveSide(move)} change={`${money(last.value)} on ${withWeekday(last.date)}`} note={`${listed}, ${start}`} />
      )}
      {points.length >= LEAST_CLOSES ? (
        <PriceChart
          points={values}
          marks={marks}
          markWords={(mark) => markWords(mark, marks)}
          levels={[{ price: first.value, name: 'Start' }]}
          days={[first, middle, last].map(({ date }) => footDay(date, last.date))}
          label={`${symbol} daily closes since it listed, from ${money(first.value)} on ${withWeekday(first.date)} to ${money(last.value)} on ${withWeekday(last.date)}`}
        />
      ) : (
        <p className="text-sub text-ink-2">{`${closesSoFar(points.length)}, too few to draw a line.`}</p>
      )}
      <p data-price-source className="text-small text-ink-3">{`Daily closes: Yahoo Finance, to ${withWeekday(last.date)}`}</p>
    </section>
  );
}

/** The same card on a listing's own page, which reads its closes itself. */
export function ListingPrice({ symbol, listedOn, listed }: { symbol: string; listedOn: string; listed: string }) {
  const { status, runs, again } = useListingRuns([{ symbol, ipoDate: listedOn }]);
  return <ListingPriceCard symbol={symbol} listed={listed} run={runs[symbol]} status={status} again={again} />;
}
