import { finishedCloses } from '@/components/radar/finished-closes';
import { ChartOutline } from '@/components/ScreenKitCharts';
import { PRICE_HISTORY_DAYS, pointsWithin } from '@/lib/price-range';
import { readDoing } from './read-doing';
import { TickerLeadChart } from './TickerLeadChart';

/** The days sent to the phone: the longest range, and a week so a year that starts on a holiday is not called short. */
const DAYS_SENT = PRICE_HISTORY_DAYS + 7;

/** As tall as the chart and its range switch, so what is under them stays put. */
export function NotScannedChartLoading() {
  return (
    <div data-testid="not-scanned-chart-loading" aria-busy="true" className="mt-[16px] min-h-[284px]">
      <p role="status" className="sr-only">Reading its daily closes.</p>
      <ChartOutline tall={176} />
    </div>
  );
}

/**
 * The chart a scored stock's page leads with, for a name Lyra does not score: its Watchlist row draws one, and its own
 * page said there was none. The closes are the ones "How it is doing" reads for the same page, so nothing more is asked
 * for. Nothing is drawn when they were not read: that card says so once.
 */
export async function NotScannedChart({ symbol, currency, solo = false, accountLevel, paid }: {
  symbol: string;
  /** The currency its price came in. */
  currency: string;
  /** No account here: the level kept in this browser is read on the device. */
  solo?: boolean;
  /** The level the signed-in reader watches for. */
  accountLevel?: number;
  paid?: number | null;
}) {
  const doing = await readDoing(symbol);
  // A currency that is not a plain code, as London's pence, is not printed down the side of a chart.
  if (!doing || !/^[A-Z]{3}$/.test(currency)) return null;
  const { points } = finishedCloses(symbol, doing.own);
  return <TickerLeadChart symbol={symbol} series={{ currency, points: pointsWithin(points, DAYS_SENT) }} solo={solo} accountLevel={accountLevel} paid={paid} />;
}
