'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HeadlineFigure } from '@/components/ScreenKit';
import { AgainstIndexChart, ChartKeys, type ChartPin } from '@/components/ScreenKitCharts';
import { Sentences } from '@/components/Sentences';
import { Segmented, SpanSwitch } from '@/components/ScreenKitForms';
import { writtenDay } from '@/lib/local-day';
import { CandleDetails, CandlesBody, CandlesUnread } from './CandleCards';
import type { Candles } from './candles';
import { DotCard } from './DotCard';
import type { DotStory } from './dot-story';
import type { ShareMarks } from './share-marks';
import { DividendRail, MarksNote, ShareMarkCard, SplitLines } from './ShareMarks';
import { useChartLook, useKeptRange, type ChartLook } from './chart-choice';
import { ADJUSTED, SPANS, type DoingView, type Span } from './how-it-is-doing';

const LOOKS: Array<{ value: ChartLook; label: string }> = [{ value: 'line', label: 'Line' }, { value: 'candles', label: 'Candles' }];

/**
 * The "How it is doing" card (mockups/ticker-v3.html, frame 1e): the change over the chosen span, the index
 * beside it, the switch, the two lines and their names. Every figure arrives worked out; this holds only which
 * span is showing and which dot is open. It opens on the longest span the stock's closes cover. `pins` are each
 * span's numbered dots, in the order of `views`: touch one for what happened that day and the closes around it, in a
 * panel under the chart (`stories`, by the dot's number).
 *
 * `marks` are the splits and dividends (mockups/company-page-dots-v3.html), on the line and on the candles. One panel is
 * open at a time. Without `marks` nothing is said of either. A panel that opens below the screen is brought into view, and
 * a screen reader hears that it opened, as the reader's place stays on the mark that was pressed.
 *
 * `rowsShown` is false where the page has no What is new card, and the key then names no row.
 *
 * With `candles` a switch at the top changes the line for bars (mockups/chart-candles-v3.html). The line is what a new
 * reader sees, the choice is remembered on the device, and the span carries over. Where only closes are known the line
 * stays and the card says why. A stock listed under a month ago has no line yet, so its few bars show with no switch.
 */
export function HowItIsDoingCard({ symbol, indexName, views, pins = [], stories = {}, marks, candles, rowsShown = true }: { symbol: string; indexName: string; views: DoingView[]; pins?: ChartPin[][]; stories?: Record<number, DotStory>; marks?: ShareMarks; candles?: Candles; rowsShown?: boolean }) {
  const dotName = rowsShown ? 'Its row under What is new' : 'What happened that day';
  const [look, setLook] = useChartLook();
  const [span, setSpan] = useKeptRange<Span>(`doing:${symbol}`, views[views.length - 1]?.span ?? '1M', SPANS);
  // The dot's own number, not its place: a shorter span shows fewer dots, and an open one that is still there stays open.
  const [openDot, setOpenDot] = useState<number | null>(null);
  const [openMark, setOpenMark] = useState<string | null>(null);
  const [bar, setBar] = useState<number | null>(null);
  // One panel at a time: opening one closes the other.
  const pickDot = (next: number | null) => {
    setOpenDot(next);
    setOpenMark(null);
  };
  const pickMark = (next: string | null) => {
    setOpenMark(next);
    setOpenDot(null);
    setBar(null);
  };
  const pickBar = (next: number) => {
    setBar(next);
    setOpenMark(null);
  };
  const [reading, setReading] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  // Only as far as it takes, and not at all when it is in view. No behaviour named: it slides or not as the reader's own setting asks (globals.css).
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'nearest' });
  }, [openDot, openMark]);
  const pickSpan = (next: Span) => {
    setSpan(next);
    setBar(null);
  };
  const wanted = views.length === 0 ? 'candles' : look;
  const bars = candles?.status === 'read' && candles.views.length > 0 ? candles : null;
  const barsView = bars ? bars.views.find((candidate) => candidate.span === span) ?? bars.views[bars.views.length - 1]! : null;
  const onlyCloses = candles?.status === 'read' && !bars;
  const showing: ChartLook = candles && wanted === 'candles' && !onlyCloses ? 'candles' : 'line';
  const lineView = views.find((candidate) => candidate.span === span) ?? views[views.length - 1];
  const shown = (lineView && pins[views.indexOf(lineView)]) ?? [];
  // A dot the span does not reach has no panel: it is not on the chart to point at.
  const story = showing === 'line' && openDot !== null && shown.some((pin) => pin.number === openDot) ? stories[openDot] : undefined;
  const here = showing === 'line' ? lineView && marks?.line[views.indexOf(lineView)] : bars && barsView ? marks?.bars[bars.views.indexOf(barsView)] : undefined;
  const splits = here?.splits ?? [];
  const dividends = here?.dividends ?? [];
  // As with a dot: a mark this span does not reach has no panel.
  const pressed = openMark === null ? undefined : [...splits, ...dividends].find(({ ids }) => ids.includes(openMark));
  const told = (pressed?.ids ?? []).flatMap((id) => marks?.stories[id] ?? []);
  const opened = story?.title ?? told[0]?.title;
  const pressable = (showing === 'line' && shown.length > 0) || splits.length > 0 || dividends.length > 0;
  const extras = {
    over: splits.length > 0 ? <SplitLines spots={splits} open={openMark} onOpen={pickMark} /> : undefined,
    under: dividends.length > 0 ? <DividendRail spots={dividends} open={openMark} onOpen={pickMark} /> : undefined,
    dividends: dividends.length > 0,
    note: marks ? <MarksNote none={marks.none} unread={marks.unread} /> : undefined,
  };
  return (
    <>
      <section aria-label="How it is doing" data-testid="ticker-doing" className="terminal-panel grid gap-[8px] rounded-panel p-[16px]">
        <h2 className="text-body font-[650] text-ink">How it is doing</h2>
        {candles && views.length > 0 ? <Segmented label="Line or candles" value={showing} onChange={setLook} options={LOOKS} /> : null}
        {showing === 'line' ? (
          lineView ? <LineBody symbol={symbol} indexName={indexName} views={views} view={lineView} shown={shown} onSpan={pickSpan} openDot={openDot} onDot={pickDot} dotName={dotName} {...extras} /> : null
        ) : bars && barsView ? (
          <CandlesBody symbol={symbol} candles={bars} view={barsView} onSpan={pickSpan} chosen={bar} onChoose={pickBar} reading={reading} onReading={() => setReading(!reading)} dotName={dotName} {...extras} />
        ) : (
          <CandlesUnread symbol={symbol} />
        )}
        {pressable ? <p role="status" data-opened className="sr-only">{opened ? `Opened under the chart: ${opened}` : ''}</p> : null}
        {onlyCloses && wanted === 'candles' ? (
          <p role="status" className="text-small text-ink-2">
            <Sentences plain headline="Candles need each day's open, high and low." lines={['Lyra has only the close for this one.']} />
          </p>
        ) : null}
      </section>
      {story || told[0] ? (
        // Clear of the row of jumps above and the bar at the foot of a phone.
        <div ref={panel} className="min-w-0 scroll-mb-[96px] scroll-mt-[calc(122px+env(safe-area-inset-top))]">
          {story ? <DotCard story={story} /> : <ShareMarkCard story={told[0]!} others={told.slice(1)} />}
        </div>
      ) : null}
      {showing === 'candles' && bars && barsView ? <CandleDetails candles={bars} view={barsView} chosen={bar} reading={reading} onLine={views.length > 0 ? () => setLook('line') : undefined} /> : null}
    </>
  );
}

/** The two lines, as the card has always drawn them. */
function LineBody({ symbol, indexName, views, view, shown, onSpan, openDot, onDot, dotName, over, under, dividends, note }: { symbol: string; indexName: string; views: DoingView[]; view: DoingView; shown: ChartPin[]; onSpan: (span: Span) => void; openDot: number | null; onDot: (number: number | null) => void; dotName: string; over?: ReactNode; under?: ReactNode; dividends: boolean; note?: ReactNode }) {
  const open = shown.findIndex((pin) => pin.number === openDot);
  const first = shown[0]?.number;
  return (
    <>
      <HeadlineFigure label={view.label} value={view.figure} note={view.against ?? undefined} />
      {views.length > 1 ? (
        <SpanSwitch label="How far back" value={view.span} onChange={onSpan} options={views.map((option) => ({ value: option.span, label: option.span }))} />
      ) : null}
      <AgainstIndexChart own={view.own} index={view.index} days={view.days} label={view.heard} pins={shown} pinWords={false} over={over} openPin={open < 0 ? null : open} onPin={(place) => onDot(place === null ? null : shown[place]?.number ?? null)} />
      {under}
      <ChartKeys label="Lines in the chart" keys={[{ name: symbol, slot: 'own' as const }, ...(view.index ? [{ name: indexName, slot: 'index' as const }] : []), ...(first === undefined ? [] : [{ name: dotName, slot: 'number' as const, number: first }]), ...(dividends ? [{ name: 'Dividend', slot: 'coin' as const }] : [])]} />
      {note}
      <p className="text-xs text-ink-3">
        Yahoo Finance daily closes, to {writtenDay(view.through)}
        <span className="block">{ADJUSTED}</span>
      </p>
    </>
  );
}
