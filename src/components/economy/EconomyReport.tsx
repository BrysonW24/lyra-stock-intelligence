'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { DetailDrawer } from '@/components/DetailDrawer';
import { Action, HeadlineFigure, ListCard, Notice, PlainRow, SourceLine, kitLabelClass } from '@/components/ScreenKit';
import { Spark } from '@/components/ScreenKitCharts';
import { OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { SeriesTiles, type SeriesTile } from '@/components/ScreenKitSeriesTiles';
import { Sentences } from '@/components/Sentences';
import { openedHere } from '@/components/TapLine';
import { CHART_PACK_EDITION, CHART_PACK_PDF } from '@/lib/economy/chart-pack-map';
import { openLauncher, type CardAsk } from '@/lib/launcher-events';
import { FigureChart } from './FigureChart';
import { GROUPS, externalClass, packPlace } from './IndicatorCharts';
import { linesSaid, pairOf, readingsOf, smallLine, type FigurePair } from './economy-lines';
import {
  RBA_AIM, available, changeLine, changeRow, companionMissing, companionOf, companionWords, drawnAmount, drawnName, drawnObservation, figureName, labelOf, readable,
  shortLabel, shownValue, tileNote, when,
} from './figure-words';
import { periodLabel } from '@/lib/economy/period';
import { absBackOn, dateWords, nextFigures } from '@/lib/economy/release-dates';
import type { EconomyIndicator, EconomyQuestion, EconomyRead } from '@/lib/economy/types';
import { VerdictChip } from '@/components/economy/VerdictChip';
import { QUESTION_SHORT, VERDICT_LABEL, dayMonth, keptWords, primaryFigure, secondaryFigure, sourceLinkWords } from '@/components/economy/economy-format';

const CONTRIBUTION_IDS = new Set([
  'contribHousehold',
  'contribPrivateInvestment',
  'contribGovernment',
  'contribPublicInvestment',
  'contribExports',
]);

/** A figure's own page, where it opens on a phone (explore-economy-v3.html frame 2). */
const figureHref = (id: string) => `/economy/${id}`;

/** From 1280 a figure opens in the right panel; under it, as its own page. */
function inPanel() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1280px)').matches;
}

/** A click with a key held, or not with the main button, is the browser's: a new tab, a new window. */
function plainClick(event: MouseEvent) {
  return event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

/** Opens a figure in the panel from 1280. Under it the link goes to the figure's own page. */
type OpenFigure = (id: string, event: MouseEvent<HTMLElement>) => void;

const ROW = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5';

/** A related figure. Every one but the figure whose detail this is opens as its own figure. */
function IndicatorRow({ indicator, current, open }: { indicator: EconomyIndicator; current?: string; open?: OpenFigure }) {
  const unavailable = !readable(indicator);
  const body = (
    <>
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-[13px] font-medium text-ink-title">{indicator.label}</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">{indicator.measures}</p>
      </div>
      {/* Phone: the figure wraps under the label, full width and left-aligned so it reads
          straight down. Wider: it sits beside the label, right-aligned like a ledger. */}
      <div className="w-full sm:w-auto sm:shrink-0 sm:text-right">
        <p className={`font-mono text-[13px] font-semibold ${unavailable ? 'text-ink-dim' : 'text-ink-title'}`}>
          {primaryFigure(indicator)}
        </p>
        {/* A figure kept from the RBA's tables already names both agencies. */}
        <p className="mt-0.5 text-xs text-ink-3">{unavailable || indicator.kept?.via ? '' : `${indicator.agency} \u00b7 `}{secondaryFigure(indicator)}</p>
      </div>
    </>
  );
  if (indicator.id === current) return <li className={`${ROW} py-2.5`}>{body}</li>;
  return (
    <li>
      <Link href={figureHref(indicator.id)} prefetch={false} onClick={(event) => open?.(indicator.id, event)} className="flex min-h-11 items-center gap-3 py-2.5 transition hover:bg-well/40">
        <div className={`${ROW} min-w-0 flex-1`}>{body}</div>
        <ChevronRight aria-hidden size={16} className="shrink-0 text-ink-3" />
      </Link>
    </li>
  );
}

export function SourceList({ indicators }: { indicators: EconomyIndicator[] }) {
  return (
    <details className="group mt-3 rounded-cell border border-line bg-well/40 px-3 py-2">
      <summary className="min-h-11 cursor-pointer select-none text-[12px] font-medium text-ink-3 transition hover:text-ink-2 max-md:py-3.5">
        Where these numbers come from
      </summary>
      <ul className="mt-2 space-y-1.5 max-md:space-y-0">
        {indicators.map((i) => (
          <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-ink-3">
            <span className="min-w-0">
              <span className="text-ink-2">{i.label}</span>
              {' - '}
              <span className="break-all font-mono">{i.seriesKey}</span>
              {i.period && <span>{` - ${periodLabel(i.period)}`}</span>}
              {i.annualSpan && <span>{` (yearly change ${i.annualSpan})`}</span>}
            </span>
            {i.sourceUrl && (
              <a
                href={i.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-0.5 text-ink-2 underline-offset-2 hover:text-accent hover:underline min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11"
              >
                {sourceLinkWords(i)} <ArrowUpRight size={11} />
              </a>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The figures behind a verdict, with the contributions to growth under their own line, as the question card had them. */
function RelatedFigures({ question, current, open }: { question: EconomyQuestion; current: string; open?: OpenFigure }) {
  const contributions = question.indicators.filter((i) => CONTRIBUTION_IDS.has(i.id));
  const main = question.indicators.filter((i) => !CONTRIBUTION_IDS.has(i.id));
  const quarter = contributions.find((i) => i.period)?.period;
  return (
    <>
      {main.length > 0 && <ul className="divide-y divide-line">{main.map((i) => <IndicatorRow key={i.id} indicator={i} current={current} open={open} />)}</ul>}
      {contributions.length > 0 && (
        <div className="mt-3">
          <p className="text-[12px] font-medium text-ink-2">
            Where the {quarter ? periodLabel(quarter) : 'latest quarter'}&apos;s growth came from
          </p>
          <p className="text-xs text-ink-3">
            <Sentences plain headline="Percentage points of that quarter's growth." lines={['Imports and stock changes are not listed.']} />
          </p>
          <ul className="mt-1 divide-y divide-line">{contributions.map((i) => <IndicatorRow key={i.id} indicator={i} current={current} open={open} />)}</ul>
        </div>
      )}
    </>
  );
}

/** Why there is no figure, as explore-economy-v3.html frame 3 says it: "RBA table, tried 13 Dec". A failed fetch is never cached, so it was this visit. */
function unavailableReason(i: EconomyIndicator, today?: string) {
  if (i.id === 'realWages') return 'No matching wages and prices';
  // The RBA publishes each series in a statistical table; the ABS answers figure by figure.
  return `${i.agency} ${i.agency === 'RBA' ? 'table' : 'figure'}${today ? `, tried ${dayMonth(today)}` : ' did not load'}`;
}

const unstopped = (words: string) => words.replace(/\.$/, '');

/** The tile quotes the dollar to two places, as drawn ("US$0.68"); its detail keeps the RBA's four. */
const tileAmount = (i: EconomyIndicator) => (i.unit === 'usd' ? `US$${i.value.toFixed(2)}` : drawnAmount(i));

/**
 * One figure as a tile, as explore-economy-v3.html draws it: its name, the figure, a grey three-year line and its period.
 * What it moved by is one tap down, on the opened figure. A kept figure has no line, which would say it moved: it has
 * the day it was read, and a newer release that was due since. The whole of it is said to a screen reader.
 */
function tileOf(i: EconomyIndicator, today: string | undefined, picked: boolean): SeriesTile {
  const tile = { href: figureHref(i.id), prefetch: false, picked };
  if (!readable(i)) {
    const reason = unavailableReason(i, today);
    return { ...tile, name: labelOf(i), figure: 'Not read', note: reason, said: `${labelOf(i)} Not read, ${reason}` };
  }
  const name = drawnName(i);
  const figure = tileAmount(i);
  const kept = keptWords(i);
  if (kept.length) {
    // The first of the kept words is said once, by the notice over the tiles: it could not be refreshed, or came through the RBA.
    const read = kept.filter((line) => /^(Last read|Read) /.test(line) || / figure is not here yet\.$| was due /.test(line));
    return { ...tile, name, figure, note: [tileNote(i, today), ...read.map(unstopped)], said: `${name} ${[figure, when(i), ...kept.map(unstopped)].join(', ')}` };
  }
  const line = smallLine(i);
  return {
    ...tile,
    name,
    figure,
    plain: true,
    values: line.length ? line.map((point) => point.value) : undefined,
    note: tileNote(i, today),
    said: `${name} ${[figure, when(i), line.length ? `line from ${shortLabel(line[0]!.period)}` : ''].filter(Boolean).join(', ')}`,
  };
}

const CARD = 'terminal-panel min-w-0 rounded-panel p-[16px]';

/** A card with its title and a quiet line under it, and what it holds: the version 3 drawings' .card, h2 and .more. */
function TitledCard({ title, label = title, more, className = '', children }: { title: string; label?: string; more?: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={`${CARD} ${className}`}>
      <h2 className="text-body font-[650] text-ink">{title}</h2>
      {more ? <p className="mt-[2px] text-sub text-ink-2">{more}</p> : null}
      <div className="mt-[12px]">{children}</div>
    </section>
  );
}

/** "grew 2.1%", "fell 0.3%", "was flat", at the precision the tile shows. */
function movedWords(v: number) {
  const places = v !== 0 && Math.abs(v) < 0.1 ? 2 : 1;
  const shown = Number(v.toFixed(places));
  return shown > 0 ? `grew ${Math.abs(v).toFixed(places)}%` : shown < 0 ? `fell ${Math.abs(v).toFixed(places)}%` : 'was flat';
}

/**
 * The finding: what its two figures say, and no more. Whether people are better off is read from pay and income, which
 * are not beside it, so it is not said here, though explore-economy-v3.html titles its made-up figures "Bigger, not
 * better off per person". "Output grew 1.9%, and 0.5% per person."
 */
export function findingWords(total: number, each: number): string {
  const output = movedWords(total);
  const person = movedWords(each);
  const [way, amount] = person.split(' ');
  if (!output.startsWith(`${way} `)) return `Output ${output}, but ${person} per person.`;
  return way === 'was' ? 'Output was flat, in total and per person.' : `Output ${output}, and ${amount} per person.`;
}

/** A figure's period after its name: "Inflation, year to Oct 2026". */
const periodAfter = (i: EconomyIndicator) => when(i).replace(/^Year /, 'year ');

/** The two figures the page opens on, when both were read just now for the same period. */
function findingOf(indicators: EconomyIndicator[]) {
  const total = indicators.find((i) => i.id === 'gdp');
  const each = indicators.find((i) => i.id === 'gdpPerCapita');
  if (!available(total) || !available(each) || total.period !== each.period || when(total) !== when(each)) return null;
  return { total, each };
}

/**
 * The card the page opens on, as explore-economy-v3.html frame 1 draws it: the finding as its title, output as the big
 * figure with output per person under it, then the two as lines. Neither is green or red: the page takes no side.
 */
function LeadCard({ total, each, className }: { total: EconomyIndicator; each: EconomyIndicator; className: string }) {
  const pair = pairOf(total, [each]);
  return (
    <section aria-label="Output" className={`${CARD} ${className}`}>
      <h2 className="text-body font-[650] text-ink">{unstopped(findingWords(shownValue(total), shownValue(each)))}</h2>
      <div className="mt-[12px]">
        <HeadlineFigure label={`Output, ${periodAfter(total)}`} value={drawnAmount(total)} change={`${drawnAmount(each)} per person`} />
      </div>
      {pair ? <div className="mt-[8px]"><FigureChart indicator={total} pair={pair} /></div> : null}
    </section>
  );
}

/** The page carries the name the menu opens it by (nav-pages.ts). The drawings head it "Australia's economy". */
const ECONOMY_TITLE = 'Australian Economy';

/** Number words for a count read at a glance ("Two figures"), digits past ten. */
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** This month's Chart Pack, as explore-economy-v3.html frame 1c draws it. It is links only, so it stands when no figure could be read. */
function PackCard({ today, className }: { today?: string; className?: string }) {
  // The dated edition is from the reviewed pack map. Past its next due date the card keeps the evergreen links.
  const dated = !!today && today >= CHART_PACK_EDITION.released && today < CHART_PACK_EDITION.next;
  return (
    <TitledCard
      title={dated ? "This month's Chart Pack" : 'RBA Chart Pack'}
      label="RBA Chart Pack"
      more={dated ? `RBA · released ${dateWords(CHART_PACK_EDITION.released)} · ${CHART_PACK_EDITION.charts} charts` : undefined}
      className={className}
    >
      <div className="grid grid-cols-2 gap-[8px]">
        <Action wide href="/economy/chart-pack">Read in Lyra</Action>
        <Action wide quiet href={CHART_PACK_PDF} external>RBA PDF</Action>
      </div>
      {dated ? <p className="mt-[8px] text-sub text-ink-2">Next pack due {dateWords(CHART_PACK_EDITION.next)}</p> : null}
    </TitledCard>
  );
}

/** The rows of what changed, in the drawing's order. */
const CHANGED = ['cashRate', 'cpi', 'gdp', 'unemployment', 'savingRatio', 'dollar'];

const changedRows = (indicators: EconomyIndicator[], today?: string) =>
  CHANGED.map((id) => indicators.find((i) => i.id === id)).filter(available).flatMap((i) => {
    const words = changeRow(i, today);
    return words ? [{ i, words }] : [];
  });

/**
 * What changed, as explore-economy-v3.html frame 1d draws it: a row a figure, with what it was, its three-year line, the
 * figure and how far it moved. Each is compared with its own reading before: Lyra keeps no past Chart Packs, so it
 * cannot compare pack with pack, and the card's name says so.
 */
function Changed({ rows, className }: { rows: ReturnType<typeof changedRows>; className: string }) {
  const lines = linesSaid(rows.map(({ i }) => i));
  return (
    <div className={`min-w-0 ${className}`}>
      <ListCard title="What changed since the last figures" sub={`Each against the reading before it${lines ? ` · lines show ${lines}` : ''}`}>
        {rows.map(({ i, words }) => {
          const line = smallLine(i);
          return (
            <PlainRow
              key={i.id}
              tall
              strong
              name={words.name}
              second={words.second}
              value={words.value}
              valueNote={words.note}
              mark={line.length ? <Spark plain values={line.map((point) => point.value)} /> : undefined}
            />
          );
        })}
      </ListCard>
    </div>
  );
}

/** A figure's name inside a sentence: "inflation", "the dollar", but "GDP growth" keeps its capitals. */
const inSentence = (name: string) => (/^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

/** Whose next date it is: "Next jobs growth figures"; the RBA decides its rate. */
const nextName = (i: EconomyIndicator) => (i.id === 'cashRate' ? 'Next cash rate decision' : `Next ${inSentence(labelOf(i))} figures`);

/** The same, with "the" where English wants it: "the cash rate", but "inflation". */
const TAKES_THE: ReadonlySet<string> = new Set(['cashRate', 'cpiTrimmed', 'participation', 'bondYield10', 'homeLoanRate', 'termsOfTrade', 'currentAccount']);
const asked = (i: EconomyIndicator) => `${TAKES_THE.has(i.id) ? 'the ' : ''}${inSentence(labelOf(i))}`;

/** What the row asks, once, when it is tapped. It asks for the figure only: Lyra holds nothing on why one moved. */
const askAbout = (i: EconomyIndicator): CardAsk => ({ question: `What is the latest on ${asked(i)} in Australia?`, card: 'Economy', about: asked(i) });

/** Every reading of the figure, newest first. A year's growth has each quarter's own beside it. */
function Readings({ indicator }: { indicator: EconomyIndicator }) {
  return (
    <dl className="divide-y divide-line text-sub">
      {readingsOf(indicator).map(({ period, value, quarter }) => (
        <div key={period} className="flex justify-between gap-2 py-1">
          <dt>{periodLabel(period)}</dt>
          <dd className="text-right">
            <span className="font-mono tabular-nums text-ink">{value}</span>
            {quarter ? <span className="block text-xs text-ink-3">{quarter} in the quarter</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What stands under an opened figure's number: what it is or its companion, where the chart's keys do not say it, and the RBA's aim. */
function figureNote(i: EconomyIndicator, indicators: EconomyIndicator[], pair: FigurePair | undefined) {
  const beside = pair ? '' : companionWords(i, i.kept ? [] : indicators);
  const [first, ...rest] = [beside && `${beside}.`, i.id === 'cpi' ? RBA_AIM : ''].filter(Boolean);
  return first ? <Sentences plain headline={first} lines={rest} /> : undefined;
}

/**
 * An opened figure, as explore-economy-v3.html frame 2 draws it: its name and period, the figure and what it moved by,
 * then its chart with the figure it is read beside. Under it, one card of rows: the next figures, its Chart Pack section
 * and what it measures, then what the drawing leaves out and the page had: every reading, and what the figure means,
 * with the verdict it feeds, its related figures and its sources. Then Ask Lyra.
 */
function TileDetail({ indicator: i, indicators, question, ask, today, open }: {
  indicator: EconomyIndicator;
  /** Every figure on the page, where the companion series is found. */
  indicators: EconomyIndicator[];
  /** Absent for a context tile: it feeds no verdict, so there is no answer or related list to show. */
  question?: EconomyQuestion;
  /** Opens Ask with a question to start from. */
  ask: (ask: CardAsk) => void;
  today?: string;
  /** From 1280 a related figure opens in the panel in place of this one. */
  open?: OpenFigure;
}) {
  const place = packPlace(i.id);
  const next = nextFigures(i.id, today);
  const kept = keptWords(i);
  // A kept figure is not said to have moved: its change line is left out.
  const change = kept.length ? '' : changeLine(i, drawnObservation).text;
  const pair = pairOf(i, indicators);
  const companion = pair ? undefined : companionOf(i, indicators);
  const gone = pair ? undefined : companionMissing(i, indicators);
  return (
    <>
      {kept.length ? <Notice headline={kept[0]} lines={kept.slice(1)} /> : null}
      {readable(i) ? (
        <section aria-label={labelOf(i)} className={CARD}>
          <HeadlineFigure label={`${labelOf(i)}, ${periodAfter(i)}`} value={drawnAmount(i)} change={change || undefined} note={figureNote(i, indicators, pair)} />
          <div className="mt-[8px]"><FigureChart indicator={i} pair={pair} /></div>
        </section>
      ) : (
        <div className={`${CARD} flex flex-col`}>
          <span className={kitLabelClass}>{labelOf(i)}</span>
          <span className="text-body font-semibold text-ink">Not read</span>
          <span className="text-xs text-ink-3">{unavailableReason(i, today)}</span>
        </div>
      )}
      <ListCard label="About this figure">
        {companion ? (
          <PlainRow tall name={companion.label} value={drawnAmount(companion.indicator)} second={companion.indicator.period === i.period ? undefined : when(companion.indicator)} />
        ) : null}
        {/* A companion that did not load has no tile to say so, so its row says it here, with the reason. */}
        {gone ? (readable(gone.indicator)
          ? <PlainRow tall name={gone.label} value={drawnAmount(gone.indicator)} second={`${when(gone.indicator)} · ${unstopped(keptWords(gone.indicator)[1]!)}`} />
          : <PlainRow tall name={gone.label} value="Not read" second={unavailableReason(gone.indicator, today)} />) : null}
        {/* With the figure itself missing, the date would read as the row above's, so it is named. */}
        {next ? <PlainRow tall name={readable(i) ? 'Next figures' : nextName(i)} value={`${next.agency} · ${next.date}`} /> : null}
        {place && (
          <PlainRow
            tall
            name="In the Chart Pack"
            // The RBA's cash rate chart draws its target; this figure is the month's average, so it is not given the chart's name.
            second={i.id === 'cashRate' ? undefined : place.chart}
            value={`${place.drawn} ${place.drawn === 1 ? 'chart' : 'charts'}`}
            href={`/economy/chart-pack?section=${place.slug}`}
            chevron
          />
        )}
        <OpeningRow name="What this measures" openGroup={`economy-${i.id}`}>
          <p className="text-sub text-ink-2">{i.measures}</p>
          {/* The chart's credit names the publication, as drawn; the agency's own key for the series is kept here. */}
          <p className="break-words text-xs text-ink-3">Series: {i.seriesKey}</p>
          <div className="flex flex-wrap gap-x-4">
            {i.sourceUrl && <a className={externalClass} target="_blank" rel="noopener noreferrer" href={i.sourceUrl}>{sourceLinkWords(i)} <ArrowUpRight size={14} /></a>}
            {next && <a className={externalClass} target="_blank" rel="noopener noreferrer" href={next.url}>{next.agency === 'RBA' ? 'RBA schedule' : 'ABS calendar'} <ArrowUpRight size={14} /></a>}
          </div>
        </OpeningRow>
        {readable(i) ? <OpeningRow name="View readings" openGroup={`economy-${i.id}`}><Readings indicator={i} /></OpeningRow> : null}
        {question && (
          <OpeningRow name="What this means" second={`${QUESTION_SHORT[question.id]}: ${VERDICT_LABEL[question.verdict].toLowerCase()}`} openGroup={`economy-${i.id}`}>
            <div className="space-y-2">
              <VerdictChip verdict={question.verdict} prefix={QUESTION_SHORT[question.id]} />
              <p className="text-sub leading-relaxed text-ink-2">{question.answer}</p>
              {question.wouldChange && (
                <p className="text-sub leading-relaxed text-ink-2"><span className="font-semibold text-ink">What would change this: </span>{question.wouldChange}</p>
              )}
              <p className="text-sub leading-relaxed text-ink-2"><span className="font-semibold text-ink">What this cannot tell you: </span>{question.cannotTell}</p>
              <h3 className="pt-1 text-sub font-semibold text-ink">Related figures</h3>
              <RelatedFigures question={question} current={i.id} open={open} />
              <SourceList indicators={question.indicators} />
            </div>
          </OpeningRow>
        )}
      </ListCard>
      <Action wide onClick={() => ask(askAbout(i))}>Ask Lyra about {asked(i)}</Action>
    </>
  );
}

/** The tile whose detail carries a verdict, for Simple mode's links to /economy#growth and the rest. */
function tileFor(questions: EconomyQuestion[], shown: ReadonlySet<string>, questionId: string) {
  const question = questions.find((q) => q.id === questionId);
  return question?.indicators.find((i) =>
    shown.has(i.id) && questions.find((q) => q.indicators.some((item) => item.id === i.id))?.id === question.id)?.id;
}

/**
 * Where each card stands from 1280. Beside the finding, as explore-economy-v3.html's laptop frame draws it: the finding on
 * the wide left with Rates and prices and the Chart Pack at its right, and the other groups under them. The cards keep the
 * phone's order in the page, so a keyboard and a screen reader meet them in the order a phone shows.
 */
const BESIDE_THE_FINDING: Record<string, string> = {
  lead: 'xl:col-start-1 xl:row-start-1 xl:row-span-2',
  'Rates and prices': 'xl:col-start-2 xl:row-start-1',
  pack: 'xl:col-start-2 xl:row-start-2',
  Growth: 'xl:col-start-1 xl:row-start-3',
  'Jobs and pay': 'xl:col-start-2 xl:row-start-3',
  Households: 'xl:col-start-1 xl:row-start-4',
  'Trade and the dollar': 'xl:col-start-2 xl:row-start-4 xl:row-span-2',
  changed: 'xl:col-start-1 xl:row-start-5',
};

/** The same with no finding to open on, as while the ABS does not answer: two even columns, with no hole where it stood. */
const WITHOUT_A_FINDING: Record<string, string> = {
  'Rates and prices': 'xl:col-start-1 xl:row-start-1',
  Growth: 'xl:col-start-2 xl:row-start-1',
  'Jobs and pay': 'xl:col-start-1 xl:row-start-2 xl:row-span-2',
  Households: 'xl:col-start-2 xl:row-start-2',
  pack: 'xl:col-start-2 xl:row-start-3',
  'Trade and the dollar': 'xl:col-start-1 xl:row-start-4',
  changed: 'xl:col-start-2 xl:row-start-4',
};

export function EconomyReport({ read, today }: { read: EconomyRead; today?: string }) {
  const router = useRouter();
  const [opened, setOpened] = useState<string | null>(null);
  const indicators = useMemo(() => [...read.questions.flatMap((q) => q.indicators), ...read.context], [read]);
  const groups = useMemo(() => GROUPS.map(({ title, ids }) => {
    const rows = ids.map((id) => indicators.find((i) => i.id === id)).filter((item) => item !== undefined);
    for (const [id, companionId] of [['cpi', 'cpiTrimmed'], ['gdpPerCapita', 'population']]) {
      if (!ids.includes(id) || rows.some((i) => i.id === id && readable(i))) continue;
      const other = indicators.find((i) => i.id === companionId);
      if (available(other)) rows.push(other);
    }
    return { title, rows };
  }).filter((group) => group.rows.length > 0), [indicators]);
  const shown = useMemo(() => new Set(groups.flatMap((group) => group.rows.map((i) => i.id))), [groups]);
  // The notice counts the tiles that say "Not read" under it, as drawn, and names none: each says so itself.
  // A figure with no tile that did not load says so in the detail it sits in.
  const tiles = groups.flatMap((group) => group.rows);
  const blank = tiles.filter((i): boolean => !readable(i));
  // While the ABS has announced that it is switched off, its blanks say so: until the day it expects to be back, or until it answers.
  const backOn = indicators.some((i) => i.agency === 'ABS' && i.provenance === 'live') ? null : absBackOn(today);
  const waiting = backOn ? blank.filter((i) => i.agency === 'ABS').length : 0;
  const missing = blank.length - waiting;
  const kept = tiles.filter((i) => i.provenance === 'kept').length;
  const throughRba = tiles.filter((i) => i.kept?.via).length;
  const unrefreshed = kept - throughRba;
  const selected = indicators.find((i) => i.id === opened);
  const question = read.questions.find((q) => q.indicators.some((i) => i.id === opened));
  const finding = findingOf(indicators);
  const changed = changedRows(indicators, today);
  const place = finding ? BESIDE_THE_FINDING : WITHOUT_A_FINDING;
  // From 1280 a tile or a related figure opens in the panel; under it, its link opens the figure's own page.
  const open = useCallback<OpenFigure>((id, event) => {
    if (!inPanel() || !plainClick(event)) return;
    event.preventDefault();
    openedHere();
    setOpened(id);
    // A related figure takes this panel over: start at its top, on Close, as a panel that has just opened does.
    const panel = event.currentTarget.closest('[role="dialog"]');
    if (!panel) return;
    panel.scrollTop = 0;
    panel.querySelector<HTMLElement>('button[aria-label="Close"]')?.focus();
  }, []);
  /** The kit's tiles are plain links, so the card that holds them hears the click first and opens the figure beside them. */
  const openTile = (event: MouseEvent<HTMLElement>) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="/economy/"]');
    const id = link?.getAttribute('href')?.slice(figureHref('').length);
    if (id && shown.has(id)) open(id, event);
  };
  const close = useCallback(() => {
    setOpened(null);
    // Closing forgets a #growth the page was opened with, so Back does not open it again.
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);
  useEffect(() => {
    function reveal() {
      const id = tileFor(read.questions, shown, window.location.hash.slice(1));
      if (!id) return;
      // Under 1280 the figure is its own page. The address is replaced, so Back returns to where the reader came from.
      if (inPanel()) setOpened(id);
      else router.replace(figureHref(id));
    }
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [read.questions, shown, router]);

  // `empty` counts what was read just now. With a last figure to show, the page shows it.
  if (read.empty && !indicators.some(readable)) {
    return (
      <div className="mx-auto max-w-2xl space-y-[12px] pb-24 xl:pb-6">
        <PageHeader title={ECONOMY_TITLE} sub="Official figures · ABS and RBA" backHref="/" />
        <NoFigures />
        <PackCard today={today} />
      </div>
    );
  }

  return (
    <div className="mx-auto min-w-0 max-w-[1160px] space-y-[12px] pb-24 xl:pb-6">
      <PageHeader title={ECONOMY_TITLE} sub={kept > 0 ? 'Official figures · ABS and RBA' : 'Latest official figures · ABS and RBA'} backHref="/" />
      {unrefreshed > 0 && (
        <Notice
          headline={`${COUNT[unrefreshed] ?? unrefreshed} ${unrefreshed === 1 ? 'figure' : 'figures'} couldn't be refreshed.`}
          lines={[unrefreshed === 1 ? 'It shows the last one Lyra read, with its date.' : 'Each shows the last one Lyra read, with its date.']}
        />
      )}
      {throughRba > 0 && (
        <Notice
          headline={`${COUNT[throughRba] ?? throughRba} ABS ${throughRba === 1 ? 'figure comes' : 'figures come'} through the RBA.`}
          lines={[throughRba === 1 ? "The ABS did not answer, so it shows the RBA's copy, with its date." : "The ABS did not answer, so each shows the RBA's copy, with its date."]}
        />
      )}
      {backOn && waiting > 0 && (
        <Notice
          headline={`The ABS has its service switched off until ${dayMonth(backOn)}.`}
          lines={[`${COUNT[waiting] ?? waiting} ${waiting === 1 ? 'figure is' : 'figures are'} waiting for it.`]}
        />
      )}
      {missing > 0 && (
        <Notice
          kind="caution"
          headline={`${COUNT[missing] ?? missing} ${missing === 1 ? 'figure' : 'figures'} could not be read.`}
          lines={[missing === 1 ? 'Lyra shows nothing in its place.' : 'Lyra shows nothing in their place.']}
        />
      )}
      <div onClickCapture={openTile} data-testid="economy-cards" className={`grid min-w-0 gap-[12px] xl:items-start xl:gap-[16px] ${finding ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'xl:grid-cols-2'}`}>
        {finding ? <LeadCard {...finding} className={place.lead!} /> : null}
        {groups.map(({ title, rows }) => {
          const lines = linesSaid(rows);
          return (
            <TitledCard key={title} title={title} more={lines ? `Lines show ${lines}` : undefined} className={place[title]}>
              <SeriesTiles label={title} tiles={rows.map((i) => tileOf(i, today, opened === i.id))} />
            </TitledCard>
          );
        })}
        <PackCard today={today} className={place.pack} />
        {changed.length > 0 ? <Changed rows={changed} className={place.changed!} /> : null}
      </div>
      <SourceLine
        words={`${changed.length > 0 ? "Lyra's comparison of each figure with the one before it, not the RBA's words · " : ''}Figures: ABS and RBA`}
        href="/economy/how-to-read"
        linkLabel="How to read these"
      />
      <DetailDrawer open={!!selected} onClose={close} title={selected ? labelOf(selected) : ''} subtitle={ECONOMY_TITLE}>
        {selected ? <TileDetail key={selected.id} indicator={selected} indicators={indicators} question={question} ask={(asked) => { close(); openLauncher('chat', asked); }} today={today} open={open} /> : null}
      </DetailDrawer>
    </div>
  );
}

/** Nothing could be read, as explore-economy-v3.html frame 5 draws it: say so, offer to try again, and point to the agencies' own figures. */
function NoFigures() {
  return (
    <div className={`${CARD} grid gap-[12px]`}>
      <Notice kind="trouble" headline="The figures could not be read just now." lines={['Nothing is shown in their place.']} />
      <Action wide quiet onClick={() => window.location.reload()}>Try again</Action>
      <div className="flex flex-wrap gap-x-4">
        <a className={externalClass} href="https://www.abs.gov.au/statistics/economy" target="_blank" rel="noopener noreferrer">ABS economy statistics</a>
        <a className={externalClass} href="https://www.rba.gov.au/statistics/" target="_blank" rel="noopener noreferrer">RBA statistics</a>
      </div>
    </div>
  );
}

/**
 * One figure as its own page (/economy/<figure>), as explore-economy-v3.html frame 2 draws it on a phone: headed with
 * the figure's name over the page it belongs to. Its related figures open their own pages.
 */
export function EconomyFigure({ read, id, today }: { read: EconomyRead; id: string; today?: string }) {
  const indicators = useMemo(() => [...read.questions.flatMap((q) => q.indicators), ...read.context], [read]);
  const indicator = indicators.find((i) => i.id === id);
  const question = read.questions.find((q) => q.indicators.some((i) => i.id === id));
  return (
    <div className="mx-auto min-w-0 max-w-2xl space-y-[12px] pb-24 xl:pb-6">
      <PageHeader title={figureName(id) ?? ECONOMY_TITLE} sub={figureName(id) ? ECONOMY_TITLE : undefined} backFallback="/economy" />
      {!indicator || (read.empty && !readable(indicator))
        ? <NoFigures />
        : <TileDetail indicator={indicator} indicators={indicators} question={question} ask={(asked) => openLauncher('chat', asked)} today={today} />}
    </div>
  );
}
