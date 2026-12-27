'use client';

/**
 * The price parts of a confirm card, as ai-confirm-card-v3.html draws them: the name led by its price and the day's
 * move with a small line of the last 30 days beside it, and a price level dashed across those 30 days. The price and
 * the move come from the server with the card. The closes are public ones, read by ticker alone.
 */
import { useEffect, useState } from 'react';
import { TickerRow } from '@/components/ScreenKit';
import { ChartKeys, ChartOutline, Spark, type ChartKey } from '@/components/ScreenKitCharts';
import { PriceAroundLevel } from '@/components/ScreenKitLevel';
import { markWords, priceMarks } from '@/components/tickers/candles';
import type { PriceWords } from '@/lib/ai/price-words';
import { alertLines } from '@/lib/alert-chart';
import { formatSharePrice } from '@/lib/format';
import { pointsWithin } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { tradeCurrency } from '@/lib/symbols';

/** The drawing's span: 24 Nov to 24 Dec. */
const DAYS = 30;

type Close = { date: string; value: number };
/** 'none': no closes could be read, so nothing is drawn and the card is as it was. */
type Read = { points: Close[]; finished: boolean } | 'reading' | 'none';
/** How far the first close may sit inside the 30 days and the chart still be called 30 days: weekends and holidays. */
const SLACK_DAYS = 7;
const DAILY_CLOSES = 'Daily closes: Yahoo Finance';

const dayWords = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The last 30 days of closes for one name. The name row and the chart of one card share a single request. */
function useCardCloses(symbol: string): Read {
  const [read, setRead] = useState<Read>('reading');
  useEffect(() => {
    let here = true;
    void requestHoldingCloses(symbol, '1y').then((closes) => {
      if (!here) return;
      const series = closes?.[symbol];
      const points = pointsWithin((series?.dates ?? [])
        .map((date, place) => ({ date, value: series!.closes[place]! }))
        .filter(({ value }) => Number.isFinite(value)), DAYS);
      setRead(points.length < 2 ? 'none' : { points, finished: series!.lastDayFinished !== false });
    });
    return () => { here = false; };
  }, [symbol]);
  return read;
}

/**
 * The card's name row: logo, ticker, company and industry, then the price with the day's move under it. A name the
 * scan does not hold has no price, and the row is then its name alone: never a 0 and never a dash. Whose price it is and
 * its day sit under the row, or whose closes the small line is where there is no price.
 */
export function CardName({ symbol, company, price }: { symbol: string; company?: string; price?: PriceWords }) {
  const read = useCardCloses(symbol);
  const spark = read === 'none'
    ? undefined
    : read === 'reading'
      ? <span aria-hidden data-outline className="block h-[24px] w-[44px] shrink-0 rounded-[4px] bg-line max-[359px]:hidden" />
      : <Spark values={read.points.map(({ value }) => value)} />;
  const from = price?.from ? `Price: ${price.from}` : typeof read === 'object' ? DAILY_CLOSES : null;
  return (
    <div className="min-w-0">
      <ul data-card-name>
        <TickerRow symbol={symbol} company={company} value={price?.price} sub={price?.move.text} subTone={price?.move.tone} spark={spark} />
      </ul>
      {from ? <p data-card-from className="text-xs text-ink-3">{from}</p> : null}
    </div>
  );
}

/**
 * The reader's level on the last 30 days of the price, with its key. Where the closes cannot be read nothing is
 * drawn, and where the level is too far from them to draw without flattening the price, the card says so in words.
 */
export function CardLevel({ symbol, level }: { symbol: string; level: number }) {
  const read = useCardCloses(symbol);
  if (read === 'none') return null;
  // The card sits in the conversation, which is read aloud as it changes, so the wait is drawn and not said.
  if (read === 'reading') return <div aria-busy="true"><ChartOutline tall={96} /></div>;
  const money = (price: number) => formatSharePrice(price, tradeCurrency(symbol));
  const { points, finished } = read;
  const closes = points.map(({ value }) => value);
  const { levels, low, high } = alertLines({ closes, startName: '', steps: [], level, money });
  if (levels.length === 0) return <p className="text-sm text-ink-2">Too far away to draw: your {money(level)} level.</p>;
  const marks = priceMarks(low, high);
  const first = dayWords(points[0]!.date);
  const last = dayWords(points.at(-1)!.date);
  const middle = dayWords(points[Math.floor((points.length - 1) / 2)]!.date);
  // A company listed inside the 30 days has no 30 days to show, so its key says where its prices start.
  const whole = Date.parse(points.at(-1)!.date) - Date.parse(points[0]!.date) >= (DAYS - SLACK_DAYS) * 86_400_000;
  const levelWords = money(level).replace(/\.00$/, '');
  const keys: ChartKey[] = [
    { name: symbol, value: whole ? '30 days' : `Since ${first}`, slot: 'own' },
    { name: `Your level, ${levelWords}`, slot: 'index' },
  ];
  return (
    <div data-card-level className="grid gap-[8px]">
      <PriceAroundLevel
        points={closes}
        level={level}
        marks={marks}
        markWords={(mark) => markWords(mark, marks)}
        days={[first, middle, last]}
        label={`${symbol} daily closes from Yahoo Finance${finished ? '' : ', and the price so far on the last day'}, ${first} to ${last}, from ${money(closes[0]!)} to ${money(closes.at(-1)!)}, with your level at ${levelWords}`}
      />
      <ChartKeys keys={keys} label="In the chart" />
      <p data-level-from className="text-xs text-ink-3">{DAILY_CLOSES}</p>
    </div>
  );
}
