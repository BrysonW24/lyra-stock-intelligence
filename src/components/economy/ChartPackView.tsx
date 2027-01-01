'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, FileText } from 'lucide-react';
import { Action, EmptyState, HeadlineFigure, ListCard, PlainRow, SourceLine } from '@/components/ScreenKit';
import { SplitBar } from '@/components/ScreenKitCharts';
import { OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { isDrawn } from '@/lib/economy/chart-pack-figures';
import {
  CHART_PACK, CHART_PACK_DATA_NOTES, CHART_PACK_EDITION, CHART_PACK_PDF, sectionAtRba,
  type PackChart, type PackSection,
} from '@/lib/economy/chart-pack-map';
import { dateWords } from '@/lib/economy/release-dates';
import type { EconomyRead } from '@/lib/economy/types';
import { PackSections } from './PackSections';
import { SectionCharts } from './SectionCharts';
import { CARD } from './TitledCard';
import { dayMonth } from './economy-format';
import { externalClass } from './economy-groups';
import { dataFrom, drawnIn, packTotals, plural, sectionHref, shortTitle } from './pack-words';

const PAGE = 'mx-auto min-w-0 max-w-[1160px] space-y-[12px] pb-24 xl:pb-6';
/** From 1280 the wide column and the narrow one beside it, as the drawing's laptop frame sets them. */
const COLUMNS = 'grid min-w-0 gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]';

type Figures = { read?: EconomyRead; reading: boolean; today?: string };

/**
 * The figures held already, then the ones the page was still waiting for, put in place as they arrive. Nothing is swapped
 * out for them: a link pressed, or reached with the keyboard, while the agencies are asked is the same link afterwards.
 */
function useFigures(held: EconomyRead | undefined, asked: Promise<EconomyRead> | undefined): Pick<Figures, 'read' | 'reading'> {
  const [came, setCame] = useState<{ asked: Promise<EconomyRead>; read?: EconomyRead }>();
  useEffect(() => {
    if (!asked) return undefined;
    let here = true;
    const settle = (read?: EconomyRead) => { if (here) setCame({ asked, read }); };
    asked.then(settle, () => settle());
    return () => { here = false; };
  }, [asked]);
  if (!asked) return { read: held, reading: false };
  // The answer to an earlier page is not this one's.
  return came?.asked === asked ? { read: came.read ?? held, reading: false } : { read: held, reading: true };
}

/** Charts Lyra does not draw, each with whose data it is built on. */
function ChartRows({ charts }: { charts: PackChart[] }) {
  return charts.map((chart) => <PlainRow key={chart.title} tall name={chart.title} second={dataFrom([chart])} />);
}

/**
 * The section's charts that Lyra does not draw, as economy-chart-pack-v3.html frame 2b lists them. The drawing has only
 * ones on private data; some others use figures that are free and Lyra has not drawn yet, so they are a list of their own.
 */
function NotDrawn({ section }: { section: PackSection }) {
  const rest = section.charts.filter((chart) => !isDrawn(chart));
  const closed = rest.filter((chart) => chart.private);
  const waiting = rest.filter((chart) => !chart.private);
  return (
    <>
      {closed.length ? (
        <ListCard title={`${plural(closed.length, 'chart')} Lyra cannot draw`} sub={closed.length === 1 ? 'It uses private data' : 'They use private data'}>
          <ChartRows charts={closed} />
        </ListCard>
      ) : null}
      {waiting.length ? (
        <ListCard title={`${plural(waiting.length, 'chart')} Lyra does not draw yet`}>
          <ChartRows charts={waiting} />
        </ListCard>
      ) : null}
    </>
  );
}

/** A section with nothing of it drawn, as economy-chart-pack-v3.html frame 3 draws it. Which charts they are is one tap down. */
function NothingDrawn({ section }: { section: PackSection }) {
  const { charts } = section;
  const closed = charts.filter((chart) => chart.private);
  const all = closed.length === charts.length;
  return (
    <>
      <div className="terminal-panel min-w-0 rounded-panel">
        <EmptyState
          icon={FileText}
          group="research"
          line={all ? `Lyra cannot draw these ${charts.length} charts` : `Lyra does not draw these ${charts.length} charts yet`}
          second={all ? `They use private data from ${dataFrom(charts)}` : closed.length ? `${closed.length} of them ${closed.length === 1 ? 'uses' : 'use'} private data` : undefined}
          action={<Action quiet external href={sectionAtRba(section)}>See them at the RBA</Action>}
        />
      </div>
      <ListCard label="The charts by name">
        <OpeningRow name={`The ${charts.length} charts by name`}>
          <ul><ChartRows charts={charts} /></ul>
        </OpeningRow>
      </ListCard>
    </>
  );
}

function SectionPage({ section, ...figures }: { section: PackSection } & Figures) {
  const drawn = drawnIn(section);
  return (
    <div data-follows-text className={PAGE}>
      <PageHeader title={section.title} sub={`${drawn} of ${plural(section.charts.length, 'chart')} drawn by Lyra`} backFallback="/economy/chart-pack" />
      {drawn === 0 ? <NothingDrawn section={section} /> : (
        <div className={COLUMNS}>
          <SectionCharts key={section.slug} section={section} {...figures} />
          <div className="min-w-0 space-y-[12px]">
            <NotDrawn section={section} />
            <Action wide quiet external href={sectionAtRba(section)}>See them at the RBA</Action>
          </div>
        </div>
      )}
    </div>
  );
}

/** How much of the pack Lyra draws, and when the next one is due. */
function CountCard({ today }: { today?: string }) {
  const { total, drawn } = packTotals();
  const upcoming = !today || today < CHART_PACK_EDITION.next;
  return (
    <section aria-label="Drawn by Lyra" className={`${CARD} pb-[4px]`}>
      <HeadlineFigure label="Drawn by Lyra" value={`${drawn} of ${total}`} note={`Charts, from free official figures · the RBA's data runs to ${dayMonth(CHART_PACK_EDITION.dataTo)}`} />
      <div className="mt-[12px]">
        <SplitBar label={`Lyra draws ${drawn} of the ${total} charts`} parts={[{ name: 'Drawn by Lyra', share: drawn, tone: 'ink' }, { name: 'Only at the RBA', share: total - drawn, tone: 'off' }]} />
      </div>
      <ul aria-label="The parts of the bar" className="mt-[8px] flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
        <li className="inline-flex min-h-[24px] items-center gap-[6px]">
          <span aria-hidden className="h-[10px] w-[10px] shrink-0 rounded-full bg-ink-2" />
          <span><span className="font-semibold text-ink">{drawn}</span> drawn by Lyra</span>
        </li>
        <li className="inline-flex min-h-[24px] items-center">
          <span><span className="font-semibold text-ink">{total - drawn}</span> only at the RBA</span>
        </li>
      </ul>
      <ul>
        {upcoming ? <PlainRow tall name="Next pack" value={dateWords(CHART_PACK_EDITION.next)} /> : <PlainRow tall name="A newer pack" value="Due at the RBA" />}
      </ul>
    </section>
  );
}

/** The sections Lyra draws nothing of. The drawing's have only private data; some of these are not drawn yet, so each row says how it stands. */
function OnlyAtTheRba() {
  return (
    <ListCard title="Only at the RBA" sub="Lyra draws none of the charts in these sections">
      {CHART_PACK.filter((section) => drawnIn(section) === 0).map((section) => {
        const closed = section.charts.filter((chart) => chart.private).length;
        const count = plural(section.charts.length, 'chart');
        return (
          <PlainRow
            key={section.slug}
            tall
            chevron
            href={sectionHref(section)}
            name={shortTitle(section)}
            second={closed === section.charts.length ? `${count} · private data` : closed ? `${count} · ${closed} on private data` : `${count} · not drawn yet`}
          />
        );
      })}
    </ListCard>
  );
}

/**
 * The RBA Chart Pack, as economy-chart-pack-v3.html draws it: how much of it Lyra draws, each section with its lead
 * figure and line, the sections only the RBA can show, and the RBA's own PDF. `?section=` opens one section.
 */
export function ChartPackView({ read: held, asked, today, section }: {
  /** The figures held already. */
  read?: EconomyRead;
  /** The figures the agencies are still being asked for (pack-read.ts). The rest of the page is Lyra's own list and waits for nothing. */
  asked?: Promise<EconomyRead>;
  today?: string;
  section?: string;
}) {
  const figures = { ...useFigures(held, asked), today };
  const opened = CHART_PACK.find((s) => s.slug === section);
  if (opened) return <SectionPage section={opened} {...figures} />;
  return (
    <div data-follows-text className={PAGE}>
      <PageHeader title="Chart Pack" sub={`RBA · released ${dateWords(CHART_PACK_EDITION.released)}`} backFallback="/economy" />
      <div className={COLUMNS}>
        <div className="min-w-0 space-y-[12px]">
          <CountCard today={today} />
          <PackSections {...figures} />
        </div>
        <div className="min-w-0 space-y-[12px]">
          <OnlyAtTheRba />
          <Action wide quiet external href={CHART_PACK_PDF}>Open the RBA PDF</Action>
          <SourceLine words={`Opens the RBA's site in your browser · PDF, ${CHART_PACK_EDITION.pdf}`} />
          <a className={externalClass} target="_blank" rel="noopener noreferrer" href={CHART_PACK_DATA_NOTES}>Where the RBA says each chart&rsquo;s data is <ArrowUpRight aria-hidden size={14} /></a>
          <p className="text-xs text-ink-3">The RBA publishes charts only.<br />These are Lyra&rsquo;s own drawings, not the RBA&rsquo;s, and imply no endorsement by it.</p>
        </div>
      </div>
    </div>
  );
}
