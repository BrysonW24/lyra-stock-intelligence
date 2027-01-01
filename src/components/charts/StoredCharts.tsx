'use client';

import { useState, type ReactNode } from 'react';
import { HeadlineFigure, SourceLine } from '@/components/ScreenKit';
import { percentFromStart } from '@/components/ScreenKitCharts';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { SeriesTiles, type SeriesTile } from '@/components/ScreenKitSeriesTiles';
import { Sentences } from '@/components/Sentences';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { formatSessionDay, formatSharePrice, formatSignedPercent, roundsToNothing } from '@/lib/format';
import { lineSpanWords, noYear } from '@/lib/local-day';
import type { ChartedSeries } from '@/lib/world/charted';
import { changeOverLine, footDaysOf, inPeriod, periodsOf, type ClosesLine, type Period } from '@/lib/world/line-span';

/** A level as people read it: 6,845 for an index, 57.83 for a barrel. A commodity is in US dollars. */
function closeText(series: Pick<ChartedSeries, 'kind'>, close: number): string {
  const places = close >= 1000 ? 0 : 2;
  const level = close.toLocaleString('en-AU', { minimumFractionDigits: places, maximumFractionDigits: places });
  return series.kind === 'commodity' ? `US$${level}` : level;
}

/** The last close against the one before it. Null when there is no close before it to compare. */
function dayMove(series: ChartedSeries): { pct: number; moved: number } | null {
  const last = series.closes[series.closes.length - 1];
  const before = series.closes[series.closes.length - 2];
  if (last === undefined || before === undefined || !(before > 0)) return null;
  return { pct: ((last - before) / before) * 100, moved: last - before };
}

/** How far the level moved, as the drawing leads the change: "+27" for an index, "+US$45.00" for a commodity. */
function movedText(series: ChartedSeries, moved: number): string {
  const sign = moved < 0 ? '-' : '+';
  if (series.kind === 'commodity') return `${sign}${formatSharePrice(Math.abs(moved), 'USD')}`;
  const places = (series.closes[series.closes.length - 1] ?? 0) >= 1000 ? 0 : 2;
  return `${sign}${Math.abs(moved).toLocaleString('en-AU', { minimumFractionDigits: places, maximumFractionDigits: places })}`;
}

const toneOf = (pct: number | null) => (pct === null || roundsToNothing(pct) ? 'flat' : pct > 0 ? 'up' : 'down');
const lastDayOf = ({ days }: ClosesLine) => days[days.length - 1]!;
/** The first and last day of a line, or null for one that cannot be drawn. */
const endsOf = (line: ClosesLine) => (line.days.length > 1 ? { from: line.days[0]!, to: lastDayOf(line) } : null);

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
/** What a tab calls its series: a market, or a commodity. */
export type SeriesKind = { one: string; many: string };
/** "Six more markets", as explore-charts-v3.html heads the tiles. */
export const moreWords = (count: number, { one, many }: SeriesKind) => `${COUNT[count] ?? count} more ${count === 1 ? one : many}`;

/**
 * The chart that leads, as explore-charts-v3.html draws its lead card: the figure with how far it moved, the period
 * switch, then the line in percent from where the period starts, with its scale and its days. The move is the last
 * recorded close against the one before, which is the day before only when no day was missed, so it says that and
 * never "today".
 */
function LeadChart({ series, drawn, periods, period, onPeriod }: { series: ChartedSeries; drawn: ClosesLine; periods: Period[]; period: Period | undefined; onPeriod: (period: Period) => void }) {
  const lastDay = lastDayOf(series);
  const last = series.closes[series.closes.length - 1]!;
  const move = dayMove(series);
  const pct = move && formatSignedPercent(move.pct);
  // Under a cent the money prints as nought beside a percent that is not, so the percent stands alone.
  const moved = move && !roundsToNothing(move.pct) ? movedText(series, move.moved) : '';
  const points = percentFromStart(drawn.closes).flatMap((value) => value ?? []);
  const marks = points.length > 1 ? priceMarks(Math.min(...points), Math.max(...points)) : [];

  return (
    <section className="terminal-panel rounded-panel p-[16px]" aria-label={series.name}>
      <HeadlineFigure
        label={series.name}
        value={closeText(series, last)}
        lines={move && pct ? [{ figure: /[1-9]/.test(moved) ? `${moved} (${pct})` : pct, tone: toneOf(move.pct), words: 'since the close before' }] : []}
        note={`${series.kind === 'commodity' ? `Futures, US dollars${series.per ? ` per ${series.per}` : ''} · ` : ''}At the close ${formatSessionDay(lastDay)}`}
      />
      {periods.length > 1 && period ? (
        <div className="mt-[8px]">
          <SpanSwitch label={`Period for ${series.name}`} value={period} onChange={onPeriod} options={periods.map((value) => ({ value, label: value }))} />
        </div>
      ) : null}
      {marks.length > 1 ? (
        <div className="mt-[8px]">
          <PriceChart
            points={points}
            marks={marks}
            markWords={(mark) => `${mark > 0 ? '+' : ''}${markWords(mark, marks)}%`}
            days={footDaysOf(drawn)}
            label={`${series.name}, from ${closeText(series, drawn.closes[0]!)} on ${formatSessionDay(drawn.days[0])} to ${closeText(series, last)} on ${formatSessionDay(lastDay)}`}
          />
        </div>
      ) : null}
    </section>
  );
}

/** One of the other series as a tile: its change over the line, the line, then its close and newest move. A press puts it in the lead. */
function tileOf(one: ChartedSeries, line: ClosesLine, leadDay: string, open: () => void): SeriesTile {
  const move = dayMove(one);
  const since = changeOverLine(line);
  const ends = endsOf(line);
  const day = lastDayOf(one);
  const close = closeText(one, one.closes[one.closes.length - 1]!);
  const pct = move && formatSignedPercent(move.pct);
  return {
    name: one.name,
    since: since === null ? undefined : formatSignedPercent(since),
    sinceTone: toneOf(since),
    values: ends ? percentFromStart(line.closes) : undefined,
    price: close,
    day: pct ?? undefined,
    dayTone: toneOf(move?.pct ?? null),
    // The lead says its own day; a close from another day says so itself, so it never passes for the lead's.
    note: day === leadDay ? undefined : `Close ${formatSessionDay(day)}`,
    said: [
      `${one.name}: ${close}${one.per ? ` per ${one.per}` : ''} at the close ${formatSessionDay(day)}`,
      pct ? `${pct} since the close before` : '',
      since !== null && ends ? `${formatSignedPercent(since)} since ${noYear(ends.from)}` : '',
    ]
      .filter(Boolean)
      .join(', '),
    onOpen: open,
  };
}

/**
 * A tab of Charts drawn from Lyra's own record of each close, as explore-charts-v3.html draws Markets: one chart
 * leads, and every other series is a tile with its own small line. A tile puts its chart in the lead. One period
 * for the tab: the switch sets the lead's line and every tile's, and the tiles' card says the days once. Every
 * line is recorded closes: nothing here is an example and nothing is filled in. `after` sits under the charts,
 * above the source line. From 1280 the lead sits beside the tiles.
 */
export function StoredCharts({ series, kind, after }: { series: ChartedSeries[]; kind: SeriesKind; after?: ReactNode }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [wanted, setWanted] = useState<Period>('3M');
  const lead = series.find((one) => one.symbol === chosen) ?? series[0];
  if (!lead) return null;
  const rest = series.filter((one) => one !== lead);
  // Only the periods the lead's record covers. A tile with a shorter record draws from its own first day.
  const periods = periodsOf(lead);
  const period = periods.includes(wanted) ? wanted : periods[periods.length - 1];
  const within = (one: ChartedSeries): ClosesLine => (period ? inPeriod(one, period) : one);

  const lines = rest.map(within);
  const spans = lines.flatMap((line) => endsOf(line) ?? []);
  // Lines on the same days say them once, over the tiles. Where one starts later, each says its own.
  const together = spans.every(({ from, to }) => from === spans[0]!.from && to === spans[0]!.to);
  const span = together && spans[0] ? lineSpanWords(spans[0].from, spans[0].to) : null;
  const heading = moreWords(rest.length, kind);
  const LAST = 'The last figure is the move since the close before.';

  return (
    <div className={`grid min-w-0 gap-[12px] ${rest.length > 0 ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]' : ''}`} data-testid="stored-charts">
      <LeadChart series={lead} drawn={within(lead)} periods={periods} period={period} onPeriod={setWanted} />
      <div className="grid min-w-0 gap-[12px]">
        {rest.length > 0 && (
          <section aria-label={heading} className="terminal-panel rounded-panel p-[16px]">
            <h2 className="text-body font-[650] text-ink">{heading}</h2>
            <p className="mt-[2px] text-sub text-ink-2">
              <Sentences plain headline={span ? `Lines run ${span}.` : LAST} lines={span ? [LAST] : []} />
            </p>
            <div className="mt-[12px]">
              <SeriesTiles
                label={heading}
                tiles={rest.map((one, place) => {
                  const ends = endsOf(lines[place]!);
                  return { ...tileOf(one, lines[place]!, lastDayOf(lead), () => setChosen(one.symbol)), days: together || !ends ? undefined : ends };
                })}
              />
            </div>
          </section>
        )}
        {after}
        <SourceLine words="Closes: Yahoo Finance, recorded by Lyra" />
      </div>
    </div>
  );
}
