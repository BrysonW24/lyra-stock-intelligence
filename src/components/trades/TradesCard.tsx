'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { HeadlineFigure } from '@/components/ScreenKit';
import { AgainstIndexChart, ChartKeys, ChartOutline, PinKeys } from '@/components/ScreenKitCharts';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import { Under } from '@/components/portfolio/AgainstIndexCard';
import { useOwnBook } from '@/components/portfolio/use-index-or-stocks';
import { tradeLine, tradeMarks, type TradeSpan } from '@/components/trades/trade-lines';
import type { HoldingTrade } from '@/components/trades/useTradeLogs';
import { footDays, signedPct } from '@/lib/portfolio-first-card';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { currencyOf } from '@/lib/portfolio-totals';
import { holdingsKey } from '@/lib/request-holding-actions';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame, type FrameMarket } from '@/lib/request-portfolio-frame';
import type { DashboardData } from '@/types/scanner';

const SPANS: Array<{ value: TradeSpan; label: string }> = [
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '1Y', label: '1Y' },
  { value: 'Held', label: 'All' },
];
const OVER: Record<TradeSpan, string> = { '1M': 'over the month', '3M': 'over three months', '1Y': 'over the year', Held: 'over the time you have held it' };

function Card({ trades, words, children }: { trades: HoldingTrade[]; words: string; children?: ReactNode }) {
  return (
    <section className="terminal-panel rounded-panel p-4" aria-label="Your trades">
      <HeadlineFigure label="Your trades" value={`${trades.length} logged`} sub={words || undefined} />
      {children}
    </section>
  );
}

const undoneWords = (trades: HoldingTrade[]) => {
  const undone = trades.filter(({ status }) => status === 'undone').length;
  return undone ? `${undone} undone` : '';
};

/** The daily figures the line is made of, for the holdings they were read for. */
interface Read {
  held: string;
  closes: ClosesBySymbol | null;
  market: FrameMarket | null;
}

function OnTheLine({ trades, data }: { trades: HoldingTrade[]; data: DashboardData }) {
  const { holdings, waiting } = useOwnBook(data);
  const held = holdingsKey(holdings);
  /** Only shares in more than one currency need the exchange rates. */
  const mixed = new Set(holdings.map(currencyOf)).size > 1;
  const [read, setRead] = useState<Read | null>(null);
  const [span, setSpan] = useState<TradeSpan>('Held');
  /** The mark whose words are open. It is one of the period's own, so another period opens with none. */
  const [pin, setPin] = useState<{ span: TradeSpan; place: number } | null>(null);

  useEffect(() => {
    if (waiting || !held) return undefined;
    let live = true;
    void Promise.all([requestHoldingCloses(held, '5y'), mixed ? requestPortfolioFrame() : null]).then(([closes, market]) => {
      if (live) setRead({ held, closes, market });
    });
    return () => {
      live = false;
    };
  }, [held, mixed, waiting]);

  const ready = !waiting && (!held || read?.held === held);
  const drawn = useMemo(() => (ready ? tradeLine(holdings, read?.closes ?? null, read?.market ?? null, span) : null), [holdings, read, ready, span]);
  const line = drawn && 'line' in drawn ? drawn.line : null;
  const marks = useMemo(() => (line ? tradeMarks(trades, line) : null), [line, trades]);
  const on = marks ? (marks.placed ? `${marks.placed} on your line` : span === 'Held' ? 'None on your line' : 'None in this period') : '';
  // Its room is kept while the line is read, so nothing under it moves.
  const words = [on, undoneWords(trades)].filter(Boolean).join(' · ') || (drawn ? '' : '\u00a0');

  return (
    <Card trades={trades} words={words}>
      {drawn && !line ? null : (
        <div className="mt-[8px]">
          <SpanSwitch label="Period" value={span} onChange={setSpan} options={SPANS} />
        </div>
      )}
      <div className="mt-[12px]" aria-busy={!drawn || undefined}>
        {!drawn ? (
          <>
            <ChartOutline tall={112} />
            <span className="sr-only">Reading the daily prices</span>
          </>
        ) : line && marks ? (
          <>
            <AgainstIndexChart
              own={line.own}
              days={footDays(line.dates)}
              label={`Your portfolio ${OVER[span]}, ${signedPct(line.changePct)}`}
              pins={marks.pins}
              openPin={pin?.span === span ? pin.place : null}
              onPin={(place) => setPin(place === null ? null : { span, place })}
            />
            <div className="flex flex-wrap gap-x-[12px]">
              <ChartKeys label="The line in the chart" keys={[{ name: 'Your portfolio', value: signedPct(line.changePct), slot: 'own' }]} />
              <PinKeys label="Marks on the line" kinds={marks.pins.flatMap(({ kind }) => (kind ? [kind] : []))} />
            </div>
            <Under facts={[...marks.notes, ...line.facts, 'Daily closes: Yahoo Finance.']} open={drawn.open} />
          </>
        ) : (
          <Under facts={'why' in drawn ? drawn.why : []} open={drawn.open} />
        )}
      </div>
    </Card>
  );
}

/**
 * The Trade log's first card, as trades-log-v3.html draws it: how many trades are logged, and the reader's portfolio as
 * one line with a mark on the day of each. `data` is the page's read, which the holdings come from; without it, or when
 * it could not be read, the card has its figure and no picture.
 */
export function TradesCard({ trades, data }: { trades: HoldingTrade[]; data?: DashboardData }) {
  if (!data || data.unavailable) return <Card trades={trades} words={undoneWords(trades)} />;
  return <OnTheLine trades={trades} data={data} />;
}

/** The page while the log is read: the card's outline and three rows', in the shape the page will have. */
export function TradesWaiting() {
  const bar = (look: string) => <span className={`block ${look} ${SKELETON}`} />;
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-x-4">
      <p role="status" className="sr-only">Loading your trade log</p>
      <div aria-hidden className="terminal-panel grid gap-[12px] rounded-panel p-4">
        {bar('h-[12px] w-[96px]')}
        {bar('h-[34px] w-[160px]')}
        {bar('h-[112px] w-full')}
      </div>
      <div aria-hidden className="terminal-panel rounded-panel px-[16px]">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex min-h-[64px] items-center gap-[12px] border-b border-line py-[10px] last:border-b-0">
            {bar('h-[36px] w-[36px] shrink-0')}
            <span className="grid flex-1 gap-[6px]">
              {bar('h-[16px] w-[64px]')}
              {bar('h-[12px] w-[140px] max-w-full')}
            </span>
            {bar('h-[16px] w-[72px] shrink-0')}
          </div>
        ))}
      </div>
    </div>
  );
}
