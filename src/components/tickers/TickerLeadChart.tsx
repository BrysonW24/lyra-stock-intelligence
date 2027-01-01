'use client';

import { useEffect, useState } from 'react';
import { Segmented } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { useKeptRange } from '@/components/tickers/chart-choice';
import { useChartLevel } from '@/components/tickers/useChartLevel';
import { formatSharePrice, formatSignedPercent } from '@/lib/format';
import { chartEventMap, type ChartEventInput } from '@/lib/chart-event-map';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { PRICE_RANGES, canDrawAnyRange, measuredRange, type PriceRange } from '@/lib/price-range';

/** The ranges the first view offers, as the v3 review draws them. A week is on More about. */
const LEAD_RANGES = PRICE_RANGES.filter((range) => range.value !== '1W');
const OPENS_ON: PriceRange = '1M';

/** "24 Nov", or "24 Nov 2025" when the year is not the newest close's year. */
function dayWords(date: string, newest: string): string {
  const sameYear = date.slice(0, 4) === newest.slice(0, 4);
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

/**
 * The chart the stock page leads with (v3 review, money screens, 2): the daily closes with their prices down the
 * side and three days along the foot, 1M / 3M / 1Y, and the reader's own level and the price they paid dashed
 * across it and named under it. A line outside the range drawn is named with its price and said to be off the
 * chart, never moved onto it. With too few closes for any range nothing is drawn: the price above stands alone.
 * Another page that opens a name draws the same chart with one price of its own (`marked`): Saved dashes the
 * price a name was saved at, and opens on the range that holds the day it was saved (`opensOn`).
 */
export function TickerLeadChart({ symbol, series: given, earlier, solo = false, accountLevel, paid, marked, chartEvent, dayChangePct, opensOn }: {
  symbol: string;
  series?: DailyPriceSeries;
  /** The few closes before `series` that its year is measured from, still being read when the page is drawn (`closesBefore`). */
  earlier?: Promise<DailyPriceSeries['points']>;
  solo?: boolean;
  accountLevel?: number;
  /** The displayed quote's day change. The line can end at an earlier, completed close. */
  dayChangePct?: number;
  /** What the reader paid a share, in the closes' currency (`pricePaid`). */
  paid?: number | null;
  /** One more price dashed across the chart and named under it, in the closes' currency: "Saved at". */
  marked?: { name: string; value: number } | null;
  /** Verified event with original publication and session timing. */
  chartEvent?: ChartEventInput & { kind: 'earnings' | 'split' } | null;
  /** The range the chart opens on, every time. One this chart does not offer opens a month. Without it the chart opens on a month, or on the range last chosen for this stock. */
  opensOn?: PriceRange;
}) {
  const [before, setBefore] = useState<DailyPriceSeries['points']>([]);
  useEffect(() => {
    let here = true;
    setBefore((held) => (held.length > 0 ? [] : held));
    void earlier?.then((points) => { if (here) setBefore(points); }, () => undefined);
    return () => { here = false; };
  }, [earlier]);
  const series = given && before.length > 0 ? { ...given, points: [...before, ...given.points] } : given;
  const opens = LEAD_RANGES.find((option) => option.value === opensOn)?.value ?? OPENS_ON;
  const [range, setRange] = useKeptRange<PriceRange>(opensOn ? null : `price:${symbol}`, opens, LEAD_RANGES.map((option) => option.value));
  const { level } = useChartLevel({ symbol, series, solo, accountLevel });
  if (!series || !canDrawAnyRange(series)) return null;
  const chosen = LEAD_RANGES.find((option) => option.value === range) ?? LEAD_RANGES[0]!;
  const read = measuredRange(series, chosen.value);
  const money = (value: number) => formatSharePrice(value, series.currency);
  const mappedEvent = read.kind === 'line' && chartEvent && (chartEvent.timing === 'before-close' || chartEvent.timing === 'after-close') && (chartEvent.kind !== 'split' || chartEvent.timing === 'before-close')
    ? chartEventMap(read.points.map((point) => point.date), chartEvent) : null;
  const eventDay = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const eventWords = mappedEvent && chartEvent
    ? chartEvent.kind === 'split'
      ? `Split ex-date ${eventDay(chartEvent.eventDate)}, marked on its close`
      : `Earnings reported ${chartEvent.timing === 'after-close' ? 'after' : 'before'} close ${eventDay(chartEvent.eventDate)}, marked on ${eventDay(mappedEvent.session)} close`
    : null;
  const lines = [
    ...(level != null && Number.isFinite(level) && level > 0 ? [{ name: 'Your level', value: level }] : []),
    ...(paid != null && Number.isFinite(paid) && paid > 0 ? [{ name: 'You paid', value: paid }] : []),
    ...(marked && Number.isFinite(marked.value) && marked.value > 0 ? [{ name: marked.name, value: marked.value }] : []),
  ];
  let chart = <p className="flex h-[120px] items-center text-sub text-ink-2">Too few closes to draw this range.</p>;
  let offChart: string[] = [];
  let periodChange: string | null = null;
  if (read.kind === 'line') {
    const closes = read.points.map((point) => point.value);
    const first = closes[0]!;
    const last = closes.at(-1)!;
    if (first > 0 && last > 0 && Number.isFinite(first) && Number.isFinite(last)) {
      const period = read.since ? `Closes since ${read.since}` : `${chosen.label} closes`;
      periodChange = `${period} ${formatSignedPercent((last / first - 1) * 100)}`;
    }
    const low = Math.min(...closes);
    const high = Math.max(...closes);
    // A line within a tenth of the closes' own span widens the scale to hold it; one further off would flatten the price.
    const reach = (high - low || high * 0.02) * 1.1;
    const near = lines.filter((line) => line.value >= low - reach && line.value <= high + reach);
    offChart = lines.filter((line) => !near.includes(line)).map((line) => line.name);
    const marks = priceMarks(Math.min(low, ...near.map((line) => line.value)), Math.max(high, ...near.map((line) => line.value)));
    const newest = read.points.at(-1)!.date;
    const middle = read.points[Math.floor((read.points.length - 1) / 2)]!.date;
    const said = near.map((line) => `${line.name.toLowerCase()} ${money(line.value)}`).join(', ');
    chart = (
      <PriceChart
        points={closes}
        marks={marks}
        markWords={(mark) => markWords(mark, marks)}
        levels={near.map((line) => line.value)}
        days={[dayWords(read.points[0]!.date, newest), dayWords(middle, newest), dayWords(newest, newest)]}
        label={`${symbol} daily closes ${read.since ? `since ${read.since}` : `over ${chosen.words}`}, from ${money(closes[0]!)} to ${money(closes.at(-1)!)}${said ? `, with ${said}` : ''}${eventWords ? `; ${eventWords}` : ''}`}
        event={mappedEvent && chartEvent ? { at: mappedEvent.barIndex, title: chartEvent.kind === 'split' ? 'Split' : 'Earnings', detail: dayWords(mappedEvent.session, newest) } : undefined}
      />
    );
  }
  return (
    <div className="mt-[16px]" data-testid="ticker-lead-chart">
      {periodChange ? (
        <p className="mb-[8px] flex flex-wrap gap-x-[16px] gap-y-[4px] text-sub tabular-nums text-ink-2" aria-live="polite">
          {dayChangePct !== undefined && Number.isFinite(dayChangePct) ? <span>1 day {formatSignedPercent(dayChangePct)}</span> : null}
          <span>{periodChange}</span>
        </p>
      ) : null}
      {chart}
      {eventWords && mappedEvent ? (
        <a className="mt-[4px] inline-flex min-h-[44px] items-center rounded-cell text-sub text-accent underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2" href={mappedEvent.sourceUrl} target="_blank" rel="noopener noreferrer">
          {eventWords}. Read original source
        </a>
      ) : null}
      {lines.length > 0 ? (
        <dl className="mt-[4px] flex flex-wrap gap-x-[16px] gap-y-[4px] text-sub" data-chart-lines>
          {lines.map((line) => (
            <div key={line.name} className="flex items-baseline gap-[6px]">
              <dt className="text-ink-3">{line.name}</dt>
              <dd className="tabular-nums text-ink">
                {money(line.value)}
                {offChart.includes(line.name) ? <span className="text-ink-3"> · off this chart</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="mt-[8px]">
        <Segmented label="Price range" value={range} onChange={setRange} options={LEAD_RANGES.map((option) => ({ value: option.value, label: option.label }))} />
      </div>
    </div>
  );
}
