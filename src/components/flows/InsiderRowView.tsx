'use client';

import { useState, type Ref } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { LogoTile } from '@/components/LogoTile';
import { Action, HeadlineFigure, ListCard, Notice, PlainRow, SourceLine } from '@/components/ScreenKit';
import { OpeningRow, PageHeader, Segmented } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { SourceLink } from '@/components/SourceLink';
import { readWords } from '@/components/filings/filings-words';
import { SKELETON } from '@/components/phone/Figure';
import { useCloses, type Closes } from '@/components/radar/OpenedPrice';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { insiderRoleLine, insiderWord } from '@/lib/emerging-winner/insider-words';
import { formatSharePrice, formatSignedPercent } from '@/lib/format';
import { howItWorks } from '@/lib/how-it-works-links';
import { noYear, withWeekday, writtenDay } from '@/lib/local-day';
import { PRICE_RANGES, rangeRead, type PriceRange } from '@/lib/price-range';
import { companyWords, DID, filedWords, listed, lotWords, MARK, sharesWords, titleOf, tradedWords, usd, type InsiderRow, type InsiderTrade } from './insider-figures';

/** The ranges the drawing offers, opening on three months. */
const RANGES = PRICE_RANGES.filter((range) => range.value !== '1W');

/** The last close and what it did that day, as the drawing opens a trade. */
function PriceFigure({ closes }: { closes: Closes }) {
  if (closes.kind !== 'read') return null;
  const { currency, points } = closes.series;
  const last = points.at(-1);
  if (!last) return null;
  const before = points.at(-2);
  const move = before ? last.value - before.value : 0;
  return (
    <section aria-label="Price" className="terminal-panel rounded-panel p-[16px]">
      <HeadlineFigure
        label="Price"
        value={formatSharePrice(last.value, currency)}
        lines={before ? [{
          figure: `${move > 0 ? '+' : move < 0 ? '-' : ''}${formatSharePrice(Math.abs(move), currency)} (${formatSignedPercent((last.value / before.value - 1) * 100)})`,
          words: 'on the day',
          tone: move > 0 ? 'up' : move < 0 ? 'down' : 'flat',
        }] : []}
        note={`At the close, ${withWeekday(last.date)}`}
      />
    </section>
  );
}

/**
 * The company's price in percent from the start of the range, with a mark on each day a trade of this kind was filed
 * and the opened one named. A weekend's filing sits on the next close. One filed after the last close has no place on
 * the line yet, and that is said, never moved to an edge.
 */
function MarkedPrice({ row, days, closes, range }: { row: InsiderRow; days: string[]; closes: Closes; range: PriceRange }) {
  if (closes.kind === 'reading') {
    return (
      <div aria-busy data-price-reading>
        <span className="sr-only">Reading the daily closes</span>
        <span aria-hidden data-skeleton className={`block h-[200px] ${SKELETON}`} />
      </div>
    );
  }
  if (closes.kind === 'failed') return <Notice kind="trouble" headline="Data unavailable" lines={['The daily closes could not be read just now.']} />;
  const chosen = RANGES.find(({ value }) => value === range) ?? RANGES[0]!;
  const read = rangeRead(closes.series, chosen.days);
  if (read.kind !== 'line') return <p className="flex h-[120px] items-center text-sub text-ink-2">Too few closes to draw this range.</p>;
  const { points } = read;
  const first = points[0]!;
  const newest = points.at(-1)!.date;
  const change = points.map(({ value }) => (value / first.value - 1) * 100);
  const marks = priceMarks(Math.min(...change), Math.max(...change));
  const foot = (date: string) => (date.slice(0, 4) === newest.slice(0, 4) ? noYear(date) : writtenDay(date));
  const placeOf = (day: string) => (day < first.date ? -1 : points.findIndex(({ date }) => date >= day));
  const filed = row.trades[0].filed;
  const marked = days.filter((day) => placeOf(day) >= 0);
  const at = placeOf(filed);
  // Two days on one close, a weekend's and the Monday's, are one mark, and the named day has its own.
  const places = [...new Set(marked.map(placeOf))].filter((place) => place !== at);
  const thatDay = row.trades.filter((trade) => trade.filed === filed).reduce((sum, trade) => sum + trade.value, 0);
  return (
    <>
      <PriceChart
        points={change}
        marks={marks}
        markWords={(mark) => `${mark > 0 ? '+' : ''}${markWords(mark, marks)}%`}
        days={[foot(first.date), foot(points[Math.floor((points.length - 1) / 2)]!.date), foot(newest)]}
        pins={places.map((place) => ({ at: place, kind: MARK[row.side] }))}
        event={at >= 0 ? { at, kind: MARK[row.side], title: DID[row.side], detail: `${noYear(filed)} · ${usd(thatDay)}` } : undefined}
        label={`${row.symbol} daily closes ${read.since ? `since ${read.since}` : `over ${chosen.words}`}, ${formatSignedPercent(change.at(-1)!)}${marked.length ? `, with insider ${row.side === 'buy' ? 'buys' : 'sales'} filed ${listed(marked.map(noYear))}` : ''}`}
      />
      {filed > newest ? <p className="text-xs text-ink-3">{`Filed after the last close, ${withWeekday(newest)}.`}</p> : null}
    </>
  );
}

/** Each price in a filing that has several, with its day. */
function Lots({ trade }: { trade: InsiderTrade }) {
  return (
    <ul className="grid gap-[6px]">
      {trade.lots.map((lot, at) => <li key={at}>{`${lotWords(lot)}, ${lot.date ? writtenDay(lot.date) : 'day not recorded'}`}</li>)}
    </ul>
  );
}

/** One filing of several, on its own row: who and when, what it came to, then everything on the form and the form itself. */
function FilingRow({ trade }: { trade: InsiderTrade }) {
  const role = insiderRoleLine(trade.role);
  return (
    <OpeningRow name={`${insiderWord(trade.role)} · ${noYear(trade.filed)}`} value={usd(trade.value)}>
      <div className="grid gap-[6px]">
        {role ? <p>{role}</p> : null}
        <p>{`Traded: ${tradedWords(trade.lots)}`}</p>
        <p>{sharesWords(trade)}</p>
        {trade.lots.length > 1 ? <Lots trade={trade} /> : null}
        <SourceLink name="SEC EDGAR Form 4" href={trade.url} readAt={trade.readAt} className="max-w-full flex-wrap !text-xs" />
        {trade.readAt ? null : <p className="text-xs text-ink-3">Source read time not recorded.</p>}
      </div>
    </OpeningRow>
  );
}

/**
 * A row of the feed opened, as explore-flows-v3.html frame 3 draws it: the company's price, the price again with a mark
 * on each day a trade like it was filed, who it was, and the form itself. Several filings are a row each. `trades` is
 * the trades found in the filings checked for the last 30 days.
 */
export function InsiderRowView({ row, trades, notRead, name, industry, zone, onBack, view, className = '' }: {
  row: InsiderRow;
  trades: InsiderTrade[];
  /** Unchecked forms in the scan's 90 days. Null if the count or details were incomplete. */
  notRead: number | null;
  name?: string;
  industry?: string;
  zone: string;
  onBack: () => void;
  view: Ref<HTMLDivElement>;
  className?: string;
}) {
  const closes = useCloses(row.symbol, true);
  const [range, setRange] = useState<PriceRange>('3M');
  const [newest] = row.trades;
  const one = row.trades.length === 1;
  const days = [...new Set(trades.flatMap((trade) => (trade.symbol === row.symbol && trade.side === row.side ? [trade.filed] : [])))].sort();
  const read = newest.readAt ? readWords(newest.readAt, zone) : '';
  const activity = notRead === 0
    ? <PlainRow tall name="Last 30 days" second={companyWords(trades, row.symbol, row.side)} />
    : <PlainRow tall name="Last 30 days" second="Other trades may be missing." />;
  return (
    <div ref={view} tabIndex={-1} className={`min-w-0 space-y-3 outline-none ${className}`}>
      <PageHeader title={notRead !== 0 && !one ? `${titleOf(row)} shown` : titleOf(row)} sub={[row.symbol, name, industry].filter(Boolean).join(' · ')} mark={<LogoTile symbol={row.symbol} name={name} />} onBack={onBack} />
      {notRead !== 0 ? (
        <Notice headline="Only checked filings are shown." lines={[notRead === null
          ? 'Lyra could not confirm full filing coverage.'
          : `Lyra did not check ${notRead} Form 4 ${notRead === 1 ? 'filing' : 'filings'} in the 90-day scan.`]} />
      ) : null}
      <PriceFigure closes={closes} />
      <section aria-label={filedWords(row)} className="terminal-panel grid min-w-0 gap-[12px] rounded-panel p-[16px]">
        <div>
          <h2 className="text-body font-[650] text-ink">{filedWords(row)}</h2>
          <p className="text-xs text-ink-3">{`A ${row.side === 'buy' ? 'ring' : 'triangle'} for each day with an insider ${row.side === 'buy' ? 'buy' : 'sale'} filed${notRead === 0 ? '' : ' in the forms checked'}, last 30 days`}</p>
        </div>
        <Segmented label="Price range" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
        <MarkedPrice row={row} days={days} closes={closes} range={range} />
      </section>
      {one ? (
        <ListCard label="What was filed">
          <PlainRow tall name="Who" second={insiderRoleLine(newest.role) ?? 'An insider, no role recorded'} />
          <PlainRow tall name="Traded" second={tradedWords(newest.lots)} />
          {newest.lots.length > 1 ? (
            <OpeningRow name="Shares" second={sharesWords(newest)} secondWraps secondStays><Lots trade={newest} /></OpeningRow>
          ) : (
            <PlainRow tall name="Shares" second={sharesWords(newest)} />
          )}
          {activity}
        </ListCard>
      ) : (
        <ListCard title={`${row.trades.length} filings`}>
          {row.trades.map((trade) => <FilingRow key={trade.url} trade={trade} />)}
          {activity}
        </ListCard>
      )}
      <Action wide external href={newest.url}>
        {one ? 'Open the Form 4' : 'Open the newest Form 4'}
        <ArrowUpRight aria-hidden size={16} className="ml-[4px] inline" />
        <span className="sr-only">, opens in a new tab</span>
      </Action>
      <SourceLine source={`Insider trades: SEC Form 4, ${read ? `read ${read}` : 'read time not recorded'}${closes.kind === 'read' ? ' · Prices: Yahoo Finance' : ''}`} href={howItWorks('insiders')} />
    </div>
  );
}
