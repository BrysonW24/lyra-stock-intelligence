'use client';

import { AnnualPeerFigures } from './AnnualPeerFigures';
import { moreHref } from '@/lib/ticker-more';
import type { AnnualPeers } from '@/lib/sec/annual-peers';
import type { ReactNode, Ref } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { HealthChecks } from '@/components/fundamentals/HealthChecks';
import { changeWords, filingMargins, percent, quality, qualityWords, secFilingsUrl, usd, yearBefore, yearTo, type FiledRow } from '@/components/fundamentals/company-figures';
import { freeCashWords, usdWords } from '@/components/fundamentals/free-cash-words';
import { formatDay } from '@/components/LocalTime';
import { LogoTile } from '@/components/LogoTile';
import { SKELETON } from '@/components/phone/Figure';
import { ClosesNotRead, useCloses } from '@/components/radar/OpenedPrice';
import { Action, HeadlineFigure, ICON, PlainRow, SourceLine } from '@/components/ScreenKit';
import { StatTiles } from '@/components/ScreenKitCards';
import { OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { RangeBar, type RangeFill } from '@/components/ScreenKitPlan';
import { formatSharePrice, formatSignedPercent, roundsToNothing } from '@/lib/format';
import { withWeekday, writtenDay } from '@/lib/local-day';
import { companyHealth, healthWords } from '@/lib/sec/health';

const NOT_FILED = 'Not in the filing';

/**
 * The last finished close and its change from the close before it. A close is never called today's: its day is under it.
 * `label` names the ticker where the company has two, as each trades at its own price.
 */
function LastClose({ symbol, label }: { symbol: string; label: string }) {
  const closes = useCloses(symbol, true);
  const points = closes.kind === 'read' ? closes.series.points : [];
  const last = points.at(-1);
  if (closes.kind !== 'reading' && !last) return <section aria-label={label}><ClosesNotRead again={closes.kind === 'failed' ? closes.again : undefined} /></section>;
  const before = points.at(-2);
  let figure: ReactNode = (
    <div aria-busy data-price-reading>
      <span className="sr-only">Reading the price</span>
      <span aria-hidden data-skeleton className={`block h-[92px] ${SKELETON}`} />
    </div>
  );
  if (closes.kind === 'read' && last) {
    const money = (value: number) => formatSharePrice(value, closes.series.currency);
    const change = before ? last.value - before.value : null;
    const move = before ? (last.value / before.value - 1) * 100 : null;
    const flat = move !== null && roundsToNothing(move, 1);
    figure = (
      <HeadlineFigure
        label={label}
        value={money(last.value)}
        lines={change === null || move === null ? [] : [flat
          ? { figure: 'Unchanged', words: 'on the day' }
          : { figure: `${change > 0 ? '+' : '-'}${money(Math.abs(change))} (${formatSignedPercent(move)})`, words: 'on the day', tone: change > 0 ? 'up' : 'down' }]}
        note={`At the close, ${withWeekday(last.date)}`}
      />
    );
  }
  return <section aria-label={label} className="terminal-panel rounded-panel p-[16px]">{figure}</section>;
}

function FiguresCard({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <section aria-label={title} className="terminal-panel min-w-0 rounded-panel px-[16px] py-[12px]">
      <h2 className="text-body font-[650] text-ink">{title}</h2>
      {sub ? <p className="text-xs text-ink-3">{sub}</p> : null}
      {children}
    </section>
  );
}

/** A name, its figure and a bar. With no `share` the track stays empty and the figure says why. */
const FigureBar = ({ name, figure, share, tone = 'own' }: { name: string; figure: string; share: number | null; tone?: RangeFill['tone'] }) => (
  <RangeBar bare head={{ name, figure }} fills={share === null ? [] : [{ name, share, tone }]} />
);

/** What is left of each dollar of revenue. Less than nothing is a loss, so its bar is red. */
const MarginBar = ({ name, value, unverified }: { name: string; value: number | null; unverified: boolean }) => (
  <FigureBar name={name} figure={value === null ? (unverified ? 'Not verified' : NOT_FILED) : percent(value)} share={value === null ? null : Math.min(1, Math.abs(value) / 100)} tone={value !== null && value < 0 ? 'negative' : 'own'} />
);

/** An amount on a tile. A dash alone under a debt could be read as none, so a missing one says why. */
const amount = (label: string, value: number | null) => ({ label, figure: usd(value), second: value === null ? NOT_FILED : undefined });

/** Profit and the free cash beside it, on one scale: the larger of the two fills its track. */
function FreeCash({ figures }: FiledRow) {
  const { netIncome: profit, freeCashFlow: free, bank } = figures;
  const { title, note, also } = freeCashWords(figures);
  const larger = Math.max(profit ?? 0, free ?? 0);
  // Less than nought has no length of its own: its words say "minus". A missing figure has no bar at all.
  const bar = (name: string, value: number | null, missing: string, tone: RangeFill['tone']) => (value === null
    ? <p className="flex flex-wrap items-baseline justify-between gap-x-[12px] text-sub text-ink-2">{name} <span className="font-semibold text-ink">{missing}</span></p>
    : <FigureBar name={name} figure={usdWords(value, Math.max(Math.abs(profit ?? 0), Math.abs(free ?? 0)))} share={larger > 0 ? Math.max(0, value) / larger : 0} tone={tone} />);
  return (
    <FiguresCard title={title}>
      <div className="mt-[12px] grid gap-[12px]">
        {bar('Profit', profit, 'Not known', 'own')}
        {bar('Free cash', free, bank ? 'Not worked out' : 'Not known', 'third')}
      </div>
      <div className="mt-[12px] text-xs text-ink-3">
        <p>{note}</p>
        {also ? <p>{also}</p> : null}
      </div>
    </FiguresCard>
  );
}

function Revenue({ row }: { row: FiledRow }) {
  const { revenue, revenueGrowth } = row.figures;
  if (revenue === null) return <FiguresCard title="No revenue reported" sub={yearTo(row)} />;
  const before = yearBefore(row);
  const larger = Math.max(revenue, before ?? 0);
  const share = (value: number) => (larger > 0 ? Math.max(0, value) / larger : 0);
  return (
    <FiguresCard title={revenueGrowth === null ? 'Revenue for the latest full year' : `Revenue ${changeWords(revenueGrowth)} on the year`} sub={before === null ? undefined : 'This year against the year before'}>
      <div className="mt-[12px] grid gap-[12px]">
        <FigureBar name={yearTo(row)} figure={usd(revenue)} share={share(revenue)} />
        <FigureBar name="The year before" figure={before === null ? 'Not known' : usd(before)} share={before === null ? null : share(before)} tone="quiet" />
      </div>
    </FiguresCard>
  );
}

/**
 * One company's latest annual figures, as explore-fundamentals-v3.html frame 3 draws them: its price first, revenue
 * against the year before, what it keeps of each dollar, its free cash beside its profit (free-cash-and-price-spread-v3.html),
 * its cash and debt, the quality score, and the report itself.
 * The five health checks came after the drawing, so they follow the drawn rows, closed. `onExplain` opens how the score
 * is worked out: the page draws that sheet, as one drawn inside a sticky column would sit under the app's bar.
 */
export function CompanyFiguresView({ row, tickers, industry, peers, zone, onBack, onExplain, view, className = '' }: {
  row: FiledRow;
  /** "GOOGL, GOOG" where two share classes file one set of figures. */
  tickers: string;
  industry?: string;
  peers: AnnualPeers | null;
  zone: string;
  onBack: () => void;
  onExplain: () => void;
  view: Ref<HTMLDivElement>;
  className?: string;
}) {
  const { figures } = row;
  const { gross, operating } = filingMargins(row);
  const score = quality(row);
  return (
    <div ref={view} tabIndex={-1} data-company-figures={row.symbol} className={`min-w-0 space-y-3 outline-none ${className}`}>
      <PageHeader title={tickers} sub={[row.name, industry].filter(Boolean).join(' · ')} mark={<LogoTile symbol={row.symbol} name={row.name} />} onBack={onBack} />
      <LastClose key={row.symbol} symbol={row.symbol} label={tickers === row.symbol ? 'Price' : `${row.symbol} price`} />
      <Revenue row={row} />
      <FiguresCard title="What it keeps of each dollar">
        <div className="mt-[12px] grid gap-[12px]">
          <MarginBar name="Gross margin" value={gross} unverified={figures.grossMargin !== null} />
          <MarginBar name="Operating margin" value={operating} unverified={figures.operatingMargin !== null} />
        </div>
      </FiguresCard>
      <FreeCash {...row} />
      <FiguresCard title="Cash and long-term debt">
        <div className="mt-[12px]">
          <StatTiles tiles={[amount('Cash', figures.cash), amount('Long-term debt', figures.longTermDebt)]} />
        </div>
        <ul className="mt-[4px]">
          <PlainRow tall chevron name="Quality" second="How it is worked out" value={score === null ? 'No score' : qualityWords(score)} onClick={onExplain} />
          <OpeningRow name="Company health" second={healthWords(companyHealth(figures))}>
            <HealthChecks figures={{ ...figures, grossMargin: gross, operatingMargin: operating }} />
          </OpeningRow>
        </ul>
      </FiguresCard>
      <AnnualPeerFigures comparison={peers} />
      <Action quiet wide href={moreHref(row.symbol, [], 'figures')} prefetch={false}>Compare reporting periods</Action>
      <Action quiet wide external href={secFilingsUrl(row)}>
        {`Open the ${figures.form}`}
        <ArrowUpRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
      </Action>
      <SourceLine source={`${figures.form} filed ${writtenDay(figures.filed)} · SEC EDGAR, read ${formatDay(row.readAt, zone)} · figures in US dollars`} />
    </div>
  );
}
