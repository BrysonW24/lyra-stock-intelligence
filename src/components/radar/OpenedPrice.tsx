'use client';

import { useEffect, useState } from 'react';
import { HeadlineFigure, Notice } from '@/components/ScreenKit';
import { Segmented } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { SKELETON } from '@/components/phone/Figure';
import { MOVE_NOT_READ, rowMove } from '@/components/radar/words';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { formatSharePrice } from '@/lib/format';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { noYear, withWeekday, writtenDay } from '@/lib/local-day';
import { PRICE_RANGES, rangeRead, type PriceRange } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { tradeCurrency } from '@/lib/symbols';
import { figuresShown, priceText, type TickerPageMode } from '@/lib/ticker-screen';
import type { SignalRow } from '@/types/scanner';

/** The ranges the drawing offers: a month, three months and a year. */
const RANGES = PRICE_RANGES.filter((range) => range.value !== '1W');
const OPENS_ON: PriceRange = '1M';

type Closes = { kind: 'reading' } | { kind: 'failed' } | { kind: 'read'; series: DailyPriceSeries };

/**
 * A year of one name's daily closes, read when the name is opened and never before. Public prices, asked for by
 * ticker alone (lib/request-holding-closes.ts). A day still trading is not a close, so the line ends on the last
 * finished day and the price over it is the live one.
 */
function useCloses(symbol: string, wanted: boolean): Closes {
  const [closes, setCloses] = useState<Closes>({ kind: 'reading' });
  useEffect(() => {
    if (!wanted) return undefined;
    let here = true;
    setCloses({ kind: 'reading' });
    void requestHoldingCloses(symbol, '1y').then((answer) => {
      if (!here) return;
      const read = answer?.[symbol];
      if (!read || read.closes.length === 0) {
        setCloses({ kind: 'failed' });
        return;
      }
      const days = read.lastDayFinished === false ? read.closes.length - 1 : read.closes.length;
      const points = read.dates
        .slice(0, days)
        .map((date, at) => ({ date, value: read.closes[at]! }))
        .filter((point) => Number.isFinite(point.value) && point.value > 0);
      setCloses({ kind: 'read', series: { currency: tradeCurrency(symbol), points } });
    });
    return () => {
      here = false;
    };
  }, [symbol, wanted]);
  return closes;
}

/** "24 Nov", or "24 Nov 2025" when the year is not the newest close's year. */
const footDay = (date: string, newest: string) => (date.slice(0, 4) === newest.slice(0, 4) ? noYear(date) : writtenDay(date));

function Chart({ symbol, closes, range }: { symbol: string; closes: Closes; range: PriceRange }) {
  if (closes.kind === 'reading') {
    return (
      <div aria-busy data-price-reading>
        <span className="sr-only">Reading the daily closes</span>
        <span aria-hidden data-skeleton className={`block h-[200px] ${SKELETON}`} />
      </div>
    );
  }
  if (closes.kind === 'failed') return <Notice kind="trouble" headline="Data unavailable" lines={['The daily closes could not be read just now.']} />;
  const chosen = RANGES.find((option) => option.value === range) ?? RANGES[0]!;
  const read = rangeRead(closes.series, chosen.days);
  if (read.kind !== 'line') return <p className="flex h-[120px] items-center text-sub text-ink-2">Too few closes to draw this range.</p>;
  const values = read.points.map((point) => point.value);
  const marks = priceMarks(Math.min(...values), Math.max(...values));
  const newest = read.points.at(-1)!.date;
  const middle = read.points[Math.floor((read.points.length - 1) / 2)]!.date;
  const money = (value: number) => formatSharePrice(value, closes.series.currency);
  return (
    <>
      <PriceChart
        points={values}
        marks={marks}
        markWords={(mark) => markWords(mark, marks)}
        days={[footDay(read.points[0]!.date, newest), footDay(middle, newest), footDay(newest, newest)]}
        label={`${symbol} daily closes ${read.since ? `since ${read.since}` : `over ${chosen.words}`}, from ${money(values[0]!)} to ${money(values.at(-1)!)}`}
      />
      {/* The chart's own source and last day, on the card with it. */}
      <p data-price-source className="text-small text-ink-3">
        {`Daily closes${read.since ? ` since ${read.since}` : ''}: Yahoo Finance, to ${withWeekday(newest)}`}
      </p>
    </>
  );
}

/**
 * The first card of a name opened on Today's scan (explore-radar-v3.html, frame 2): the price and the day's move
 * with its day, then the daily closes over a month, three months or a year, with prices down the side and three days
 * along the foot. The price and the move are the row's own. An example has no closes behind it, so it shows its
 * made-up price alone; an example beside real rows shows no figures, and gets no card.
 */
export function OpenedPrice({ signal, mode, example }: { signal: SignalRow; mode: TickerPageMode; example: boolean }) {
  const [range, setRange] = useState<PriceRange>(OPENS_ON);
  const closes = useCloses(signal.symbol, !example);
  if (!figuresShown(signal, mode)) return null;
  const move = rowMove(signal, mode);
  const read = move && move.text !== MOVE_NOT_READ ? move : null;
  // "+1.8% today": the figure takes the move's colour and its day follows in grey, as every headline line does.
  const [figure = '', ...day] = read ? read.text.split(' ') : [];
  return (
    <section aria-label="Price" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      <HeadlineFigure
        label="Price"
        value={priceText(signal, mode)}
        lines={read ? [{ figure, words: day.join(' ') || undefined, tone: read.tone }] : []}
        note={move && !read ? MOVE_NOT_READ : undefined}
      />
      {example ? null : (
        <>
          <Segmented label="Price range" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
          <Chart symbol={signal.symbol} closes={closes} range={range} />
        </>
      )}
    </section>
  );
}
