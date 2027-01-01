'use client';

import { useEffect, useRef, useState } from 'react';
import { Action, HeadlineFigure, Notice, type FigureLine } from '@/components/ScreenKit';
import { Segmented } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { SKELETON } from '@/components/phone/Figure';
import { finishedCloses, previousSessionClose } from '@/components/radar/finished-closes';
import { MOVE_NOT_READ, rowMove } from '@/components/radar/words';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { isStoredRead } from '@/lib/bar-basis';
import { formatSharePrice } from '@/lib/format';
import { DAY_NOT_KNOWN } from '@/lib/home-words';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { noYear, withWeekday, writtenDay } from '@/lib/local-day';
import { PRICE_RANGES, measuredRange, type PriceRange } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { figuresShown, priceText, type TickerPageMode } from '@/lib/ticker-screen';
import { formatMove, moveSide } from '@/lib/updates/flat-band';
import type { SignalRow } from '@/types/scanner';

/** The ranges the drawing offers: a month, three months and a year. */
const RANGES = PRICE_RANGES.filter((range) => range.value !== '1W');
const OPENS_ON: PriceRange = '1M';

/** A year of one name's daily closes: still being read, not readable just now, or read. `again` asks once more after a failed read. */
export type Closes = { kind: 'reading' } | { kind: 'failed'; again?: () => void } | { kind: 'read'; series: DailyPriceSeries };

/** A day the page is about, marked on the line: its date, and the words beside the dot ("11 Dec" over "Contract"). */
export type MarkedDay = { date: string; title: string; detail?: string };

/** The figure over the line. The caller formats it. `tone` is for a figure that is itself a rise or a fall. */
export type PriceFigure = { label: string; value: string; tone?: FigureLine['tone']; lines: FigureLine[]; note?: string; source?: string };

/**
 * A year of one name's daily closes, read when the name is opened and never before. Public prices, asked for by
 * ticker alone (lib/request-holding-closes.ts). A day still trading is not a close, so the line ends on the last
 * finished day and the price over it is the live one.
 */
export function useCloses(symbol: string, wanted: boolean): Closes {
  const [closes, setCloses] = useState<Closes>({ kind: 'reading' });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!wanted) return undefined;
    let here = true;
    setCloses({ kind: 'reading' });
    void requestHoldingCloses(symbol, '1y').then((answer) => {
      if (!here) return;
      const read = answer?.[symbol];
      if (!read || read.closes.length === 0) {
        setCloses({ kind: 'failed', again: () => setTurn((last) => last + 1) });
        return;
      }
      setCloses({ kind: 'read', series: finishedCloses(symbol, read) });
    });
    return () => {
      here = false;
    };
  }, [symbol, wanted, turn]);
  return closes;
}

/**
 * Said where a price chart would be when its closes could not be read, with one more try. The button goes away while it
 * reads, so focus moves to the card it was in: a keyboard or a screen reader is not sent back to the top of the page.
 */
export function ClosesNotRead({ again, line = 'The daily closes could not be read just now.' }: { again?: () => void; line?: string }) {
  const place = useRef<HTMLDivElement>(null);
  const retry = () => {
    const card = place.current?.closest('section');
    if (card) {
      card.tabIndex = -1;
      card.focus({ preventScroll: true });
    }
    again?.();
  };
  return (
    <div ref={place} className="grid gap-[12px]">
      <Notice kind="trouble" headline="Data unavailable" lines={[line]} />
      {again ? <Action quiet wide onClick={retry}>Try again{' '}<span className="sr-only">to read the price</span></Action> : null}
    </div>
  );
}

/** "24 Nov", or "24 Nov 2025" when the year is not the newest close's year. */
export const footDay = (date: string, newest: string) => (date.slice(0, 4) === newest.slice(0, 4) ? noYear(date) : writtenDay(date));

/** The shortest range that holds the marked day, so the chart opens with its dot on it. A month without one. */
function opensOn(closes: Closes, day: MarkedDay | undefined): PriceRange {
  if (!day || closes.kind !== 'read') return OPENS_ON;
  const holds = RANGES.find(({ value }) => {
    const read = measuredRange(closes.series, value);
    return read.kind === 'line' && read.points[0]!.date <= day.date;
  });
  return holds?.value ?? OPENS_ON;
}

function Chart({ symbol, closes, range, day, source, priceFrom }: { symbol: string; closes: Closes; range: PriceRange; day?: MarkedDay; source?: string; priceFrom?: string }) {
  // The price above the chart can be present even when there is no line to carry the credit.
  const credit = priceFrom ? <p data-price-source className="text-small text-ink-3">Price: {priceFrom}</p> : null;
  if (closes.kind === 'reading') {
    return (
      <>
        <div aria-busy data-price-reading>
          <span className="sr-only">Reading the daily closes</span>
          <span aria-hidden data-skeleton className={`block h-[200px] ${SKELETON}`} />
        </div>
        {credit}
      </>
    );
  }
  if (closes.kind === 'failed') {
    return (
      <>
        <ClosesNotRead again={closes.again} />
        {credit}
      </>
    );
  }
  const chosen = RANGES.find((option) => option.value === range) ?? RANGES[0]!;
  const read = measuredRange(closes.series, chosen.value);
  if (read.kind !== 'line') {
    const last = closes.series.points.at(-1);
    return (
      <>
        <p className="flex h-[120px] items-center text-sub text-ink-2">Too few closes to draw this range.</p>
        {credit ?? (last ? <p data-price-source className="text-small text-ink-3">{source ?? `Last close: Yahoo Finance, ${withWeekday(last.date)}`}</p> : null)}
      </>
    );
  }
  const values = read.points.map((point) => point.value);
  const marks = priceMarks(Math.min(...values), Math.max(...values));
  const newest = read.points.at(-1)!.date;
  const middle = read.points[Math.floor((read.points.length - 1) / 2)]!.date;
  const money = (value: number) => formatSharePrice(value, closes.series.currency);
  // On the first close on or after that day: a weekend's news sits on Monday, under its own day. A day before the range
  // starts or after the newest close has no place on it, and is never moved to an edge.
  const at = day && day.date >= read.points[0]!.date ? read.points.findIndex((point) => point.date >= day.date) : -1;
  const event = day && at >= 0 ? { at, title: day.title, detail: day.detail } : undefined;
  return (
    <>
      <PriceChart
        points={values}
        marks={marks}
        markWords={(mark) => markWords(mark, marks)}
        days={[footDay(read.points[0]!.date, newest), footDay(middle, newest), footDay(newest, newest)]}
        event={event}
        label={`${symbol} daily closes ${read.since ? `since ${read.since}` : `over ${chosen.words}`}, from ${money(values[0]!)} to ${money(values.at(-1)!)}${event ? `, with ${[event.title, event.detail].filter(Boolean).join(', ')} marked at ${money(values[at]!)}` : ''}`}
      />
      {/* A stored price is a different read. A daily price shares the chart's source. */}
      {priceFrom !== 'Yahoo Finance' ? credit : null}
      <p data-price-source className="text-small text-ink-3">
        {source ?? `Daily closes${read.since ? ` since ${read.since}` : ''}: Yahoo Finance, to ${withWeekday(newest)}`}
      </p>
    </>
  );
}

/** The newest close and its change from the close before it, for a name whose price Lyra's scan does not hold. */
export function lastCloseFigure({ currency, points }: DailyPriceSeries): PriceFigure | null {
  const last = points.at(-1);
  if (!last) return null;
  const before = previousSessionClose({ currency, points });
  const move = before ? (last.value / before.value - 1) * 100 : null;
  return {
    label: 'Last close',
    value: formatSharePrice(last.value, currency),
    lines: move === null ? [] : [{ figure: formatMove(move), words: withWeekday(last.date), tone: moveSide(move) }],
  };
}

/**
 * A price over its daily closes, with prices down the side and three days along the foot. `day` marks the day the page
 * is about. With no `figure` the newest close is the figure, once the closes are read. `source` is said under the line
 * in place of Yahoo Finance and its day, for closes that are made up: they are one month, so there is no range to choose.
 */
export function PriceCard({ symbol, figure, closes, day, source }: { symbol: string; figure?: PriceFigure; closes?: Closes; day?: MarkedDay; source?: string }) {
  const [picked, setPicked] = useState<PriceRange | null>(null);
  const shown = figure ?? (closes?.kind === 'read' ? lastCloseFigure(closes.series) : null);
  return (
    <section aria-label="Price" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      {shown ? <HeadlineFigure label={shown.label} value={shown.value} valueTone={shown.tone} lines={shown.lines} note={shown.note} /> : null}
      {closes ? (
        <>
          {source ? null : <Segmented label="Price range" value={picked ?? opensOn(closes, day)} onChange={setPicked} options={RANGES.map(({ value, label }) => ({ value, label }))} />}
          <Chart symbol={symbol} closes={closes} range={picked ?? opensOn(closes, day)} day={day} source={source} priceFrom={figure?.source} />
        </>
      ) : null}
    </section>
  );
}

/**
 * The first card of a name opened on Today's scan (explore-radar-v3.html, frame 2): the price and the day's move
 * with its day, then the daily closes over a month, three months or a year. The price and the move are the row's own.
 * An example has no closes behind it, so it shows its made-up price alone; an example beside real rows shows no
 * figures, and gets no card.
 */
export function OpenedPrice({ signal, mode, example, day }: { signal: SignalRow; mode: TickerPageMode; example: boolean; day?: MarkedDay }) {
  const closes = useCloses(signal.symbol, !example);
  if (!figuresShown(signal, mode)) return null;
  const move = rowMove(signal, mode);
  const read = move && !move.text.startsWith(MOVE_NOT_READ) && move.text !== DAY_NOT_KNOWN ? move : null;
  const stored = isStoredRead(signal, mode === 'solo');
  // "+1.8% today": the figure takes the move's colour and its day follows in grey, as every headline line does.
  const [figure = '', ...when] = read ? read.text.split(' ') : [];
  return (
    <PriceCard
      symbol={signal.symbol}
      figure={{
        label: 'Price',
        value: priceText(signal, mode),
        lines: read ? [{ figure, words: when.join(' ') || undefined, tone: read.tone }] : [],
        note: move && !read ? move.text.replace(/\r?\n/g, ' · ') : undefined,
        source: signal.sample || example ? undefined : stored ? "Lyra's hourly scan" : 'Yahoo Finance',
      }}
      closes={example ? undefined : closes}
      day={day}
    />
  );
}

/** The same card for a name Lyra's scan does not hold: its last close is the figure. */
export function ClosesPrice({ symbol, day }: { symbol: string; day?: MarkedDay }) {
  return <PriceCard symbol={symbol} closes={useCloses(symbol, true)} day={day} />;
}
