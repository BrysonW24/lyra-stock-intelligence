'use client';

import { useState } from 'react';
import { Sentences } from '@/components/Sentences';
import { LineChart } from '@/components/ScreenKitCards';
import { Chips } from '@/components/ScreenKitForms';
import { CHART_PACK } from '@/lib/economy/chart-pack-map';
import { periodLabel } from '@/lib/economy/period';
import type { EconomyIndicator } from '@/lib/economy/types';
import { labelOf, monthlyIndex, observation, readable, shortLabel } from './figure-words';

export const externalClass = 'inline-flex min-h-11 items-center gap-1 text-sub font-medium text-blue-info underline underline-offset-2';

/**
 * The five groups of explore-economy-v3.html. Underemployment and participation are figures in
 * Unemployment's detail, and the contributions to growth in GDP growth's: one tap deeper.
 */
export const GROUPS = [
  { title: 'Rates and prices', ids: ['cashRate', 'cpi', 'bondYield10', 'homeLoanRate'] },
  { title: 'Growth', ids: ['gdp', 'gdpPerCapita', 'productivity', 'creditGrowth'] },
  { title: 'Jobs and pay', ids: ['unemployment', 'jobsGrowth', 'wages', 'realWages'] },
  { title: 'Households', ids: ['savingRatio', 'housePrices'] },
  { title: 'Trade and the dollar', ids: ['dollar', 'commodityPrices', 'termsOfTrade', 'currentAccount'] },
];

/** Too few readings for a chart: that, and whose the figure above it still is. */
function NoTrend({ words, credit }: { words: string; credit: string }) {
  return (
    <div>
      <p className="text-sub text-ink-3">{words}</p>
      <p className="mt-[4px] break-words text-xs text-ink-3">{`Source: ${credit}.`}</p>
    </div>
  );
}

/**
 * A figure's chart in the Chart Pack's list of sections. The underlying history records quarter-on-quarter moves even for
 * a figure headlined by an annual comparison, so it always names the series actually drawn. On /economy a figure is
 * drawn by FigureChart.
 */
export function IndicatorChart({ indicator: i }: { indicator: EconomyIndicator }) {
  // It opens at 3 years; a shorter history shows all of it.
  const [range, setRange] = useState('3');
  if (!readable(i)) return null;
  const history = (i.chartHistory ?? i.history).filter((item) => Number.isFinite(item.value));
  const last = history[history.length - 1];
  // Read from an RBA table in the ABS's place: the credit names both, as each asks to be.
  const credit = i.kept?.via
    ? `${i.agency}, through RBA table ${i.kept.via}, ${shortLabel(last?.period ?? i.period)}`
    : `${i.agency}, ${i.seriesKey}, ${periodLabel(last?.period ?? i.period)}`;
  if (!last || history.length < 2) return <NoTrend words="Not enough readings to draw a trend." credit={credit} />;
  const months = monthlyIndex(last.period) - monthlyIndex(history[0].period);
  const ranges = [1, 3, 10].filter((years) => years * 12 <= months)
    .map((y) => ({ value: String(y), label: y === 1 ? '1 year' : `${y} years` }));
  if (months % 12 || !ranges.some((r) => Number(r.value) * 12 === months)) ranges.push({ value: 'all', label: 'All' });
  const chosen = ranges.some((r) => r.value === range) ? range : 'all';
  const shown = chosen === 'all' ? history
    : history.filter((item) => monthlyIndex(last.period) - monthlyIndex(item.period) <= Number(chosen) * 12);
  const chips = ranges.length > 1 ? <Chips label={`Range for ${labelOf(i)}`} options={ranges} value={chosen} onChange={setRange} /> : null;
  // The ranges stay, so a reader can go back to one that can be drawn.
  if (shown.length < 2) return (
    <div className="min-w-0 space-y-2">
      {chips}
      <NoTrend words="Not enough readings for this range." credit={credit} />
    </div>
  );
  const first = shown[0];
  const values = shown.map((point) => point.value);
  const basis = i.unit === 'yearChange' ? 'Change over the year' : i.unit === 'percentChange' ? 'Quarterly change' : i.unit === 'points' ? 'Contribution in percentage points' : i.id === 'cashRate' ? 'Monthly average' : labelOf(i);
  const label = `${basis} from ${observation(i, first.value)} in ${periodLabel(first.period)} to ${observation(i, last.value)} in ${periodLabel(last.period)}`;
  return (
    <figure className="min-w-0 space-y-2">
      <p className="text-sub font-semibold text-ink">{basis}</p>
      {chips}
      <LineChart values={values} label={label} />
      <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums text-ink-2">
        <span>{periodLabel(first.period)} · {observation(i, first.value)}</span>
        <span>{periodLabel(last.period)} · {observation(i, last.value)}</span>
      </div>
      <figcaption className="break-words text-xs text-ink-3">
        <Sentences plain headline={`Lyra's chart from ${i.agency} data.`} lines={[`Source: ${credit}.`]} />
      </figcaption>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-sub text-blue-info">View readings</summary>
        <dl className="divide-y divide-line text-sub">
          {shown.slice().reverse().map((point) => (
            <div key={point.period} className="flex justify-between gap-2 py-1">
              <dt>{periodLabel(point.period)}</dt><dd className="font-mono">{observation(i, point.value)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </figure>
  );
}

/**
 * Where a series sits in the RBA Chart Pack (chart-pack-map.ts): the chart that Lyra draws it in,
 * its section, and how many of that section's charts Lyra draws, for "In the Chart Pack".
 */
export function packPlace(id: string) {
  for (const section of CHART_PACK) {
    const chart = section.charts.find((c) => c.drawn.includes(id));
    if (chart) return { slug: section.slug, section: section.title, chart: chart.title, drawn: section.charts.filter((c) => c.drawn.length > 0).length };
  }
  return undefined;
}
