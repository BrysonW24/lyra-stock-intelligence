'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LoadingBar } from '@/components/LoadingBars';
import { LINES_SHOWN, ListCard, PlainRow } from '@/components/ScreenKit';
import { ChartOutline, Spark } from '@/components/ScreenKitCharts';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { TryAgain } from '@/components/TryAgain';
import { keptWords } from '@/components/economy/economy-format';
import { SKELETON } from '@/components/phone/Figure';
import { drawnFigures, figuresOf, type PackFigure } from '@/lib/economy/chart-pack-figures';
import type { PackChart, PackSection } from '@/lib/economy/chart-pack-map';
import { economySeriesById } from '@/lib/economy/series';
import type { EconomyIndicator, EconomyRead } from '@/lib/economy/types';
import { FigureChart, RbaChart } from './FigureChart';
import { CARD } from './TitledCard';
import { FIRST_SPAN, lineOf, linesSaid, sharedSpans, smallLine } from './economy-lines';
import { figureHref, tileOf } from './figure-tile';
import { companionWords, drawnAmount, drawnName, figureName, readable, when } from './figure-words';

/** A figure of the section with what was read of it, if anything was. */
type Shown = PackFigure & { indicator?: EconomyIndicator };

const nameOf = ({ id, indicator }: Shown) => (indicator ? drawnName(indicator) : figureName(id) ?? id);
const agencyOf = ({ id, indicator }: Shown) => indicator?.agency ?? economySeriesById(id)?.source.agency ?? 'source';

/** What a part of growth is a part of, which "+0.3 pts" alone does not say. */
const ofWhat = (i: EconomyIndicator) => (i.unit === 'points' ? ' of GDP growth' : '');

/** Where the series Lyra draws is not all that the RBA's chart shows, or is not what its title names. */
const caveats = (chart: PackChart) => [chart.note, chart.part ? 'The RBA\u2019s chart has more lines than Lyra holds.' : undefined].filter((line) => line !== undefined);

function SmallLines({ lines }: { lines: string[] }) {
  return lines.length ? <p className="mt-[4px] text-small text-ink-3"><Sentences plain headline={lines[0]!} lines={lines.slice(1)} /></p> : null;
}

/**
 * Under a figure that could not be refreshed: when it was read. Nothing under one read just now. While the
 * agency is still being asked it says only the day, since nothing has failed yet.
 */
const keptLines = (i: EconomyIndicator, reading: boolean) => (reading ? keptWords(i).slice(1) : keptWords(i));

/**
 * One of the two charts a section opens on, as economy-chart-pack-v3.html frame 2 draws it: its name, the figure and its
 * period, the chart, then the credit, which ends with the RBA chart it stands for. Every reading is on the figure's own page.
 */
function ChartCard({ figure, period, reading }: { figure: Shown; period: string; reading: boolean }) {
  const { chart, indicator: i } = figure;
  const read = readable(i);
  return (
    <section aria-label={nameOf(figure)} className={CARD}>
      <h2 className="text-body font-[650] text-ink">{nameOf(figure)}</h2>
      {read ? (
        <>
          <p className="mt-[2px] text-sub text-ink-2">{[companionWords(i, []), `${drawnAmount(i)}${ofWhat(i)}`, when(i)].filter(Boolean).join(' · ')}</p>
          <SmallLines lines={keptLines(i, reading)} />
          <FigureChart indicator={i} period={period} rbaChart={chart.title} />
          <SmallLines lines={caveats(chart)} />
          <Link href={figureHref(i.id)} prefetch={false} aria-label={`View readings for ${nameOf(figure)}`} className="inline-flex min-h-11 items-center text-sub font-medium text-blue-info hover:underline">
            View readings
          </Link>
        </>
      ) : reading ? (
        <div className="mt-[8px]">
          <LoadingBar className="mb-[12px] h-4 w-[190px]" />
          <ChartOutline />
          <p className="text-small text-ink-3">{`${agencyOf(figure)} data`}<RbaChart title={chart.title} /></p>
        </div>
      ) : (
        <>
          <p className="mt-[8px] text-body font-semibold text-ink">Not read</p>
          <p className="text-sub text-ink-2">The {agencyOf(figure)} did not answer just now.</p>
          <p className="mt-[4px] text-small text-ink-3">{`${agencyOf(figure)} data`}<RbaChart title={chart.title} /></p>
        </>
      )}
    </section>
  );
}

/** One of the section's other figures: its name, the figure and its period, its small line, and its own page one tap down. */
function FigureRow({ figure, reading, today }: { figure: Shown; reading: boolean; today?: string }) {
  const { id, indicator: i } = figure;
  const row = { tall: true, chevron: true, href: figureHref(id), name: nameOf(figure) };
  if (reading && !readable(i)) return <PlainRow {...row} second="Reading" mark={<span aria-hidden data-skeleton className={`block h-[24px] w-[44px] shrink-0 ${SKELETON}`} />} />;
  if (!i) return <PlainRow {...row} second="Not read" />;
  const { figure: amount, note = [] } = tileOf(i, today, false);
  const line = smallLine(i);
  return (
    <PlainRow
      {...row}
      second={[`${amount}${readable(i) ? ofWhat(i) : ''}`, ...(typeof note === 'string' ? [note] : note)].join(' · ')}
      mark={line.length ? <Spark plain values={line.map((point) => point.value)} /> : undefined}
    />
  );
}

/**
 * One section's figures, as economy-chart-pack-v3.html frames 2 and 2b draw them: one period switch for the page, two
 * charts in full, then a row for each of the others. `reading` while the ABS and the RBA are still being asked: a figure
 * held already shows with its day, and one that is not is a grey outline. Once they have been asked, a figure with no last
 * good copy says its agency did not answer, over one Try again.
 */
export function SectionCharts({ section, read, reading = false, today }: { section: PackSection; read?: EconomyRead; reading?: boolean; today?: string }) {
  const [wanted, setWanted] = useState(FIRST_SPAN);
  const indicators = read ? figuresOf(read) : [];
  const figures: Shown[] = drawnFigures(section).map((figure) => ({ ...figure, indicator: indicators.find((i) => i.id === figure.id) }));
  const [charts, rows] = [figures.slice(0, 2), figures.slice(2)];
  const spans = sharedSpans(charts.map(({ indicator }) => indicator).filter(readable).map(lineOf));
  const period = spans.includes(wanted) ? wanted : spans[spans.length - 1] ?? FIRST_SPAN;
  const missing = !reading && figures.some(({ indicator }) => !readable(indicator));
  const lines = linesSaid(rows.map(({ indicator }) => indicator).filter((i) => i !== undefined));
  // A row does not name the RBA's chart, so where Lyra's line is another series the card says so once, under the rows.
  const opened = new Set(charts.map(({ chart }) => chart));
  const others = [...new Set(rows.map(({ chart }) => chart))].filter((chart) => !opened.has(chart));
  const foot = [...others.flatMap((chart) => chart.note ?? []), ...(others.some((chart) => chart.part) ? ['Some of the RBA\u2019s charts have more lines than Lyra holds.'] : []), 'Lyra\u2019s lines, from ABS and RBA data.'];
  return (
    <div className="min-w-0 space-y-[12px]" aria-busy={reading || undefined}>
      {reading && <p role="status" className="text-sub text-ink-2">Reading the latest ABS and RBA figures</p>}
      {spans.length > 1 ? <SpanSwitch label="Period for the charts" value={period} onChange={setWanted} options={spans.map((value) => ({ value, label: value }))} /> : null}
      <div className={`grid min-w-0 gap-[12px] ${charts.length > 1 ? 'md:grid-cols-2 xl:grid-cols-1' : ''}`}>
        {charts.map((figure) => <ChartCard key={figure.id} figure={figure} period={period} reading={reading} />)}
      </div>
      {rows.length ? (
        <ListCard title={`${rows.length} more drawn by Lyra`} sub={lines ? <span className={LINES_SHOWN}>Lines show {lines}</span> : undefined} foot={foot}>
          {rows.map((figure) => <FigureRow key={figure.id} figure={figure} reading={reading} today={today} />)}
        </ListCard>
      ) : null}
      {missing && <TryAgain />}
    </div>
  );
}
