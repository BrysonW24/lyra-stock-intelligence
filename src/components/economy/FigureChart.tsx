'use client';

import { useState } from 'react';
import { AgainstIndexChart, ChartKeys } from '@/components/ScreenKitCharts';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { priceMarks } from '@/components/tickers/candles';
import { periodLabel } from '@/lib/economy/period';
import { economySeriesById, publicationOf } from '@/lib/economy/series';
import type { EconomyIndicator, EconomyObservation } from '@/lib/economy/types';
import { FIRST_SPAN, drawsItself, footOf, inSpan, lineOf, markOf, spansOf, type FigurePair } from './economy-lines';
import { annual, drawnAmount, drawnObservation, labelOf, shortLabel } from './figure-words';

const publicationNamed = (id: string) => {
  const def = economySeriesById(id);
  return def ? publicationOf(def) : null;
};

/** The publication a figure is from. What pay buys is worked out from two, so it names both. */
function publishedIn(i: EconomyIndicator): string {
  if (i.kept?.via) return `RBA table ${i.kept.via}`;
  if (i.id === 'realWages') return [publicationNamed('wages'), publicationNamed('cpi')].filter(Boolean).join(' and ');
  // The key leads with its agency ("RBA f11.1 FXRUSD"), which the credit has just named.
  return publicationNamed(i.id) ?? i.seriesKey.replace(new RegExp(`^${i.agency} `), '');
}

/** The credit under a chart, as explore-economy-v3.html writes it. The ABS and RBA licences ask for it, so it stays with every chart. */
const creditOf = (i: EconomyIndicator, period: string) => `Lyra's chart from ${i.agency} data · ${publishedIn(i)}, ${shortLabel(period)}`;

/** The end of a credit in the Chart Pack: the RBA chart Lyra's stands for. Its title is an element of its own, so it can be found as written. */
export const RbaChart = ({ title }: { title: string }) => <>{' · RBA chart: '}<span>{title}</span></>;

/** "in September 2026", "on 17 Dec 2026". */
const dated = (period: string) => `${/^\d{4}-\d{2}-\d{2}$/.test(period) ? 'on' : 'in'} ${periodLabel(period)}`;

/** "Inflation from 3.8% in September 2023 to 4.3% in September 2026": a line, for a reader who hears it. */
function heard(name: string, i: EconomyIndicator, line: EconomyObservation[]) {
  const [first, last] = [line[0]!, line[line.length - 1]!];
  return `${name} from ${drawnObservation(i, first.value)} ${dated(first.period)} to ${drawnObservation(i, last.value)} ${dated(last.period)}`;
}

/**
 * A figure's chart, as explore-economy-v3.html draws its lead card and an opened figure: the period switch, the line in
 * ink with its gridlines and its periods, then the credit. Where two figures are read together (output and output per
 * person, headline inflation and the trimmed mean) the second is the dashed line, and the keys name both. Neither line
 * is green or red and nothing is washed: a rise here can be good news or bad.
 *
 * In a Chart Pack section (economy-chart-pack-v3.html frame 2) one switch at the top sets the period of every chart, so
 * `period` is given and the chart draws no switch of its own; `rbaChart` then ends the credit with the RBA chart it
 * stands for.
 */
export function FigureChart({ indicator: i, pair, period, rbaChart }: { indicator: EconomyIndicator; pair?: FigurePair; period?: string; rbaChart?: string }) {
  const [chosen, setChosen] = useState(FIRST_SPAN);
  const wanted = period ?? chosen;
  const line = lineOf(i);
  const spans = spansOf(line);
  const span = spans.includes(wanted) ? wanted : spans[spans.length - 1];
  const shown = inSpan(line, span);
  const values = shown.map((point) => point.value);
  const marks = values.length > 1 ? priceMarks(Math.min(...values), Math.max(...values)) : [];
  const theirs = pair ? new Map(lineOf(pair.indicator).map((point) => [point.period, point.value])) : null;
  const beside = theirs ? shown.map((point) => theirs.get(point.period) ?? null) : null;
  const besideLine = pair && theirs ? shown.filter((point) => theirs.has(point.period)).map((point) => ({ period: point.period, value: theirs.get(point.period)! })) : [];
  // A year's growth with no yearly run to draw: the line is each quarter's, and says so.
  const itself = drawsItself(i);
  const name = !itself ? "Each quarter's change" : annual(i) ? `${labelOf(i)} over the year` : labelOf(i);
  return (
    <figure className="min-w-0">
      {period === undefined && spans.length > 1 && span ? (
        <SpanSwitch label={`Period for ${labelOf(i)}`} value={span} onChange={setChosen} options={spans.map((value) => ({ value, label: value }))} />
      ) : null}
      {itself ? null : <p className="mt-[8px] text-sub font-semibold text-ink-2">{name}</p>}
      <div className="mt-[8px]">
        {shown.length < 2 ? (
          // The switch stays, so a reader can go back to a period that can be drawn.
          <p className="text-sub text-ink-3">{line.length < 2 ? 'Not enough readings to draw a line.' : 'Not enough readings for this period.'}</p>
        ) : pair && besideLine.length > 1 ? (
          <AgainstIndexChart
            wash={false}
            own={values}
            index={beside}
            days={footOf(shown)}
            format={(mark) => markOf(i, mark)}
            label={`${heard(pair.own, i, shown)}. ${heard(pair.other, pair.indicator, besideLine)}`}
          />
        ) : (
          <PriceChart slot="own" tall={112} points={values} marks={marks} markWords={(mark) => markOf(i, mark, marks)} days={footOf(shown)} label={heard(name, i, shown)} />
        )}
      </div>
      {pair && besideLine.length > 1 ? (
        <ChartKeys
          label="The lines in the chart"
          keys={[
            { name: pair.own, value: drawnAmount(i), slot: 'own' },
            { name: pair.other, value: drawnAmount(pair.indicator), slot: 'index' },
          ]}
        />
      ) : null}
      <figcaption className="mt-[4px] break-words text-small text-ink-3">{creditOf(i, line[line.length - 1]?.period ?? i.period)}{rbaChart ? <RbaChart title={rbaChart} /> : null}</figcaption>
    </figure>
  );
}
