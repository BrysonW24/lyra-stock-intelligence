'use client';

import { useEffect, useState, type ComponentProps } from 'react';
import { useRowOpen } from '@/components/ScreenKitOpen';
import { TickerLeadChart } from '@/components/tickers/TickerLeadChart';
import { finished } from '@/components/tickers/how-it-is-doing';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { closesMissing, rangeStart } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';

/**
 * The stock page's chart for a name opened in a list (Saved, the watchlist). The list reads one year for every name, and
 * that read starts a day after the day a year is measured from, so the opened name's few earlier closes are asked for.
 * Without them its year would differ from the stock page's. The ticker goes in the body of the request, never an address.
 * A shut row holds its chart too, so nothing is asked for until the row is opened.
 * When they do not come back the chart stays as the list's own closes draw it.
 */
export function ListLeadChart({ symbol, series, ...rest }: Omit<ComponentProps<typeof TickerLeadChart>, 'series' | 'earlier'> & { series: DailyPriceSeries }) {
  const open = useRowOpen();
  const [earlier, setEarlier] = useState<Promise<DailyPriceSeries['points']>>();
  const first = series.points[0];
  const newest = series.points.at(-1)?.date;
  const [firstDay, firstClose] = [first?.date, first?.value];
  useEffect(() => {
    if (!open) return;
    if (!firstDay || firstClose === undefined || !newest || firstDay <= rangeStart(newest, '1Y')) {
      setEarlier(undefined);
      return;
    }
    setEarlier(requestHoldingCloses(symbol.toUpperCase(), '5y').then((closes) => {
      const read = closes?.[symbol.toUpperCase()];
      if (!read) return [];
      const { dates, closes: values } = finished({ ...read, lastDayFinished: read.lastDayFinished === true });
      return closesMissing([{ date: firstDay, value: firstClose }, { date: newest, value: firstClose }], dates.map((date, at) => ({ date, value: values[at]! })));
    }));
  }, [open, symbol, firstDay, firstClose, newest]);
  return <TickerLeadChart symbol={symbol} series={series} earlier={earlier} {...rest} />;
}
