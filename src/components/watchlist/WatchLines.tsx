'use client';

import { useEffect, useState } from 'react';
import { ChartOutline, Spark, lineRangeWords, oneScale, percentFromStart, type LineRange } from '@/components/ScreenKitCharts';
import { TickerLeadChart } from '@/components/tickers/TickerLeadChart';
import { lineSpanWords } from '@/lib/local-day';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { pointsWithin } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { tradeCurrency } from '@/lib/symbols';

/** The span of a row's small line, in calendar days, as Home's Ones to watch draws its own. */
const LINE_DAYS = 30;

/** What is known of the list's daily closes: not asked for yet, on their way, read, or not readable just now. */
export type WatchCloses = { closes: ClosesBySymbol | null; reading: boolean };

/**
 * A year of daily closes for every name on the list, in one read after the rows are drawn, so the page never waits
 * for it: the rows' 30-day lines and the opened name's chart both come from it. It sends the tickers alone, in the
 * body of the request. While a changed list is read again the closes already here stay, so no line blinks.
 */
export function useWatchCloses(symbols: readonly string[]): WatchCloses {
  const key = [...new Set(symbols.map((symbol) => symbol.toUpperCase()))].sort().join(',');
  const [read, setRead] = useState<{ key: string; closes: ClosesBySymbol | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let here = true;
    void requestHoldingCloses(key, '1y').then((closes) => {
      if (here) setRead((was) => ({ key, closes: closes ?? (was?.closes ?? null) }));
    });
    return () => { here = false; };
  }, [key]);
  return { closes: read?.closes ?? null, reading: key !== '' && read?.key !== key };
}

/** A name's dated closes, oldest first, with the figures that are not prices left out. */
function pointsOf(closes: ClosesBySymbol | null, symbol: string): { date: string; value: number }[] {
  const series = closes?.[symbol.toUpperCase()];
  if (!series) return [];
  return series.dates.map((date, place) => ({ date, value: series.closes[place]! })).filter(({ value }) => Number.isFinite(value) && value > 0);
}

export interface RowLines {
  /** Each name's 30 days as percent changes from its first close. A name with fewer than two closes is not in it. */
  lines: Map<string, Array<number | null>>;
  /** The one scale the card's lines share. Null with under two lines. */
  range: LineRange | null;
  /** "24 Nov to Wed 23 Dec, -10% to +30%": the days and the scale, said once in the card. Null with no line. */
  words: string | null;
}

/** The small lines of the list's rows: 30 days each, all on one scale, and what the card says of them once. */
export function rowLines(closes: ClosesBySymbol | null, symbols: readonly string[]): RowLines {
  const lines = new Map<string, Array<number | null>>();
  let from: string | null = null;
  let to: string | null = null;
  for (const symbol of symbols) {
    const points = pointsWithin(pointsOf(closes, symbol), LINE_DAYS);
    if (points.length < 2) continue;
    lines.set(symbol, percentFromStart(points.map(({ value }) => value)));
    const first = points[0]!.date;
    const last = points[points.length - 1]!.date;
    if (from === null || first < from) from = first;
    if (to === null || last > to) to = last;
  }
  const range = oneScale([...lines.values()]);
  const days = from && to ? lineSpanWords(from, to) : null;
  const words = lines.size === 0 ? null : `${days ?? `${LINE_DAYS} days`}${range ? `, ${lineRangeWords(range)}` : ''}`;
  return { lines, range, words };
}

/**
 * The room a row keeps for its small line, with the line in it once it is read, so no row changes height when the
 * lines come in. A name with no closes keeps the room empty: it never gets a flat line.
 */
export function RowLine({ line, range }: { line?: Array<number | null>; range: LineRange | null }) {
  return (
    <span data-line-room className="flex h-[24px] w-[44px] shrink-0 max-[359px]:hidden">
      {line ? <Spark values={line} range={range} /> : null}
    </span>
  );
}

/**
 * The opened name's chart (watchlist-v3.html, picture 3): the stock page's own lead chart, so a month, three months
 * or a year of closes with the reader's level dashed across it and named under it. A level too far from the prices
 * to draw is named and said to be off the chart. While the closes are on their way it keeps the chart's room; a name
 * whose closes could not be read says so in one line and draws nothing.
 */
export function WatchChart({ symbol, closes, reading, level }: {
  symbol: string;
  closes: ClosesBySymbol | null;
  reading: boolean;
  /** The reader's own price level, already checked against splits. Left out for a score-only rule. */
  level?: number;
}) {
  const points = pointsOf(closes, symbol);
  const currency = tradeCurrency(symbol);
  // Closes with no currency to print them in are not drawn, as on the stock page.
  if (points.length >= 2 && /^[A-Z]{3}$/.test(currency)) {
    return (
      <div data-watch-chart className="terminal-panel rounded-card px-[12px] pb-[12px]">
        <TickerLeadChart symbol={symbol} series={{ currency, points }} accountLevel={level} />
      </div>
    );
  }
  if (reading) {
    // As tall as the chart will be, with its range switch and, where there is a level, the line that names it.
    return (
      <div data-watch-chart aria-busy="true" className={`terminal-panel rounded-card px-[12px] pb-[12px] pt-[16px] ${level != null ? 'min-h-[336px]' : 'min-h-[312px]'}`}>
        <p role="status" className="sr-only">Loading prices for {symbol}.</p>
        <ChartOutline tall={176} />
      </div>
    );
  }
  return <p data-watch-chart className="text-sub text-ink-2">Prices could not be read just now, so no chart is drawn.</p>;
}
