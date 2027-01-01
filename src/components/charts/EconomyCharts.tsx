'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { amount, available, labelOf, monthlyIndex, observation, readable, shortLabel, when } from '@/components/economy/figure-words';
import { HeadlineFigure, ICON, SourceLine } from '@/components/ScreenKit';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { SeriesTiles, type SeriesTile } from '@/components/ScreenKitSeriesTiles';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { dayMonth } from '@/components/economy/economy-format';
import { periodLabel } from '@/lib/economy/period';
import type { EconomyIndicator } from '@/lib/economy/types';
import { PRICES_CREDIT } from '@/lib/goal-range';

/** The charts of the Economy tab in explore-charts-v3.html's order, then the US ones; the first one that could be read leads. */
const CHARTS = ['gdp', 'gdpPerCapita', 'unemployment', 'cpi', 'cashRate', 'usCpi', 'usCoreCpi', 'usUnemployment'];

const US_CHARTS = CHARTS.filter((id) => id.startsWith('us')).length;

const RANGES = [1, 2, 5, 10].map((years) => ({ years, value: `${years}Y` }));
type Reading = EconomyIndicator['history'][number];

const shownCharts = (indicators: EconomyIndicator[]) =>
  CHARTS.flatMap((id) => {
    const indicator = indicators.find((i) => i.id === id);
    // The last US figures read are drawn too: the tab says beside them that no new ones loaded, and the day they were read.
    const shown = indicator?.agency === 'BLS' ? readable(indicator) : available(indicator);
    return indicator && shown ? [indicator] : [];
  });

/** False when no series of the tab could be read, so the tab says where the figures are instead. */
export function hasEconomyCharts(indicators: EconomyIndicator[] | undefined): indicators is EconomyIndicator[] {
  return Boolean(indicators && shownCharts(indicators).length);
}

const historyOf = (i: EconomyIndicator): Reading[] => (i.chartHistory ?? i.history).filter((point) => Number.isFinite(point.value));
const monthsOf = (history: Reading[]) => (history.length ? monthlyIndex(history[history.length - 1]!.period) - monthlyIndex(history[0]!.period) : 0);

/** Only the periods the stored series covers, and Max where it holds more than the longest of them. */
function spansOf(history: Reading[]): string[] {
  const months = monthsOf(history);
  const covered = RANGES.filter(({ years }) => years * 12 <= months);
  const longest = covered.length ? covered[covered.length - 1]!.years * 12 : 0;
  return [...covered.map(({ value }) => value), ...(months > longest ? ['Max'] : [])];
}

/** The readings inside a span, counted back from the series' own last one. */
function inSpan(history: Reading[], span: string | undefined): Reading[] {
  const years = RANGES.find(({ value }) => value === span)?.years;
  const last = history[history.length - 1];
  if (years === undefined || !last) return history;
  return history.filter((point) => monthlyIndex(last.period) - monthlyIndex(point.period) <= years * 12);
}

/** A gridline in the figure's own unit: "+0.5%" for growth, "4.5%" for a rate. */
function markOf(i: EconomyIndicator, mark: number, marks: number[]): string {
  const words = markWords(mark, marks);
  const sign = mark > 0 ? '+' : '';
  switch (i.unit) {
    case 'percentChange':
    case 'yearChange':
      return `${sign}${words}%`;
    case 'points':
      return `${sign}${words} pts`;
    case 'index':
      return words;
    case 'usd':
      return `US$${words}`;
    default:
      return `${words}%`;
  }
}

/** The first, middle and last period along the foot: "Sep qtr 2021", "Mar qtr 2024", "Sep qtr 2026". Two for a short line. */
function footOf(shown: Reading[]): string[] {
  if (shown.length < 2) return [];
  const ends = [shown[0]!, shown[shown.length - 1]!];
  const named = shown.length < 10 ? ends : [ends[0]!, shown[Math.round((shown.length - 1) / 2)]!, ends[1]!];
  return named.map(({ period }) => shortLabel(period));
}

/** What a span is called in a sentence. */
const spanWords = (span: string | undefined) => {
  const years = RANGES.find(({ value }) => value === span)?.years;
  return years === undefined ? 'every reading Lyra holds' : years === 1 ? '1 year' : `${years} years`;
};

/** What the figure's line is, where it is not the figure itself: a year's growth beside each quarter's. */
const yearlyOf = (i: EconomyIndicator) => when(i).startsWith('Year to');

/**
 * The lead chart, as explore-charts-v3.html draws it: the figure, the period switch, then its stored series as an
 * ink line with its scale and its periods. Ink, not green or red: a rise in unemployment is not good news. The
 * figure opens its own page, which holds what the drawing leaves out: each reading, the series it came from and
 * when the next one is due. A US figure has no page of its own yet, so it opens nothing. Where the figure is a year's growth and the series is each quarter's, the note says so.
 */
function LeadChart({ indicator: i, spans, span, onSpan }: { indicator: EconomyIndicator; spans: string[]; span: string | undefined; onSpan: (span: string) => void }) {
  const shown = inSpan(historyOf(i), span);
  const last = shown[shown.length - 1];
  const yearly = yearlyOf(i);
  const quarters = i.unit === 'percentChange';
  const label = i.id !== 'gdp' ? labelOf(i) : yearly ? 'Growth over the year' : 'Growth in the quarter';
  const period = i.id === 'gdp' ? periodLabel(i.period) : when(i);
  const note = quarters && yearly && shown.length > 1 ? `${period} · line is quarterly growth` : period;
  const values = shown.map((point) => point.value);
  const marks = values.length > 1 ? priceMarks(Math.min(...values), Math.max(...values)) : [];

  return (
    <section className="terminal-panel rounded-panel p-[16px]" aria-label={label}>
      {i.agency === 'BLS' ? <HeadlineFigure label={label} value={amount(i)} note={note} /> : (
        <Link href={`/economy/${i.id}`} className="flex items-center gap-[12px]">
          <span className="min-w-0 flex-1"><HeadlineFigure label={label} value={amount(i)} note={note} /></span>
          <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
        </Link>
      )}
      {spans.length > 1 && span ? (
        <div className="mt-[8px]">
          <SpanSwitch label={`Period for ${labelOf(i)}`} value={span} onChange={onSpan} options={spans.map((value) => ({ value, label: value }))} />
        </div>
      ) : null}
      {marks.length > 1 && last ? (
        <div className="mt-[8px]">
          <PriceChart
            slot="own"
            points={values}
            marks={marks}
            markWords={(mark) => markOf(i, mark, marks)}
            days={footOf(shown)}
            label={`${quarters ? 'Growth each quarter' : labelOf(i)}, from ${observation(i, shown[0]!.value)} in ${periodLabel(shown[0]!.period)} to ${observation(i, last.value)} in ${periodLabel(last.period)}`}
          />
        </div>
      ) : (
        <p className="mt-[8px] text-sub text-ink-3">Not enough readings to draw a line.</p>
      )}
    </section>
  );
}

/** One of the other charts as a tile: its name, its line in grey on its own scale, then the figure and what it is for. */
function tileOf(i: EconomyIndicator, span: string | undefined, newestYear: string, open: () => void): SeriesTile {
  const history = historyOf(i);
  const shown = inSpan(history, span);
  const years = RANGES.find(({ value }) => value === span)?.years;
  // The card says the span once. A series that does not reach that far back says where its own line starts.
  const short = years !== undefined && monthsOf(history) < years * 12 && shown.length > 1;
  const period = shortLabel(i.period);
  return {
    name: labelOf(i),
    values: shown.length > 1 ? shown.map((point) => point.value) : undefined,
    plain: true,
    price: amount(i),
    // "Sep qtr", as drawn. A reading from an earlier year than the tab's newest keeps its year.
    day: period.endsWith(newestYear) ? period.slice(0, -newestYear.length).trim() : period,
    dayTone: 'quiet',
    note: short ? `From ${shortLabel(shown[0]!.period)}` : undefined,
    said: `${labelOf(i)}: ${amount(i)}, ${when(i)}${i.unit === 'percentChange' && yearlyOf(i) && shown.length > 1 ? ', line is quarterly growth' : ''}`,
    onOpen: open,
  };
}

/**
 * The Economy tab on Production and Solo, as explore-charts-v3.html frame 1 draws it: one chart leads, and every
 * other chart is a tile with its own small line. A tile puts its chart in the lead; the lead's figure opens that
 * figure's page. One period for the tab: the switch sets the lead's line and every tile's, and the tiles' card
 * says it once. Every line is a stored ABS, RBA or US Bureau of Labor Statistics series: nothing here is an example. From 1280 the lead sits
 * beside the tiles.
 */
export function EconomyCharts({ indicators, usReadOn }: { indicators: EconomyIndicator[]; usReadOn?: string }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [wanted, setWanted] = useState('5Y');
  const charts = shownCharts(indicators);
  const lead = charts.find((i) => i.id === chosen) ?? charts[0];
  if (!lead) return null;
  const rest = charts.filter((i) => i !== lead);
  const spans = spansOf(historyOf(lead));
  const span = spans.includes(wanted) ? wanted : spans[spans.length - 1];
  const us = charts.filter((i) => i.agency === 'BLS');
  const hasUs = us.length > 0;
  const sources = !hasUs ? 'ABS and RBA' : us.length === charts.length ? PRICES_CREDIT.name : `ABS, RBA and ${PRICES_CREDIT.name}`;
  const newestYear = charts.map((i) => periodLabel(i.period).slice(-4)).sort().pop()!;

  return (
    <div className={`grid min-w-0 gap-[12px] ${rest.length > 0 ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]' : ''}`} data-testid="economy-charts">
      <LeadChart indicator={lead} spans={spans} span={span} onSpan={setWanted} />
      <div className="grid min-w-0 gap-[12px]">
        {rest.length > 0 && (
          <section aria-label="More economy charts" className="terminal-panel rounded-panel p-[16px]">
            <h2 className="text-body font-[650] text-ink">More economy charts</h2>
            <p className="mt-[2px] text-sub text-ink-2">{`Lines show ${spanWords(span)}`}</p>
            <div className="mt-[12px]">
              <SeriesTiles label="More economy charts" tiles={rest.map((i) => tileOf(i, span, newestYear, () => setChosen(i.id)))} />
            </div>
          </section>
        )}
        <SourceLine words={`Figures: ${sources}`} />
        {!hasUs && <p className="text-xs text-ink-3">US figures did not load.</p>}
        {hasUs && us.length < US_CHARTS && <p className="text-xs text-ink-3">Some US figures are missing.</p>}
        {us.some((i) => i.provenance === 'kept') && <p className="text-xs text-ink-3">New US figures did not load.</p>}
        {hasUs && usReadOn && <p className="text-xs text-ink-3">{`US figures were read on ${dayMonth(usReadOn)} ${usReadOn.slice(0, 4)}.`}</p>}
        {us.map((i) => i.status && <p key={i.id} className="text-xs text-ink-3">{`The Bureau marks ${labelOf(i)} for ${shortLabel(i.period)} ${i.status}.`}</p>)}
        {hasUs && <p className="text-xs text-ink-3">{PRICES_CREDIT.note}</p>}
      </div>
    </div>
  );
}
