'use client';

import { useEffect, useRef, useState } from 'react';
import { TickerRow } from '@/components/ScreenKit';
import { Spark, lineRangeWords, oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import { formatSharePrice, formatSignedPercent } from '@/lib/format';
import { dayOfMove, moveWithDay } from '@/lib/home-words';
import { lineSpanWords } from '@/lib/local-day';
import { pricedRowWords, type PricedRow } from '@/lib/mark-price';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { priceSources } from '@/lib/price-as-of';
import { pointsWithin } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { NOT_COVERED, requestTickerLookup } from '@/lib/request-quote';

/** A name is looked up once the typing rests this long, so half a ticker is not. */
const TYPING_REST_MS = 700;
const LOOKUP_LIMIT_MS = 10_000;
/** The span of a row's small line, in calendar days. */
const LINE_DAYS = 30;

/** One typed name: on its way, priced, or a few words on why it has no price. */
type TypedName =
  | { state: 'reading' }
  | { state: 'priced'; symbol: string; company?: string; price: string; move?: string; tone: 'up' | 'down' | 'flat'; /** The move beside the price says its day. */ dayed: boolean; from: PricedRow }
  | { state: 'none'; words: string }
  | { state: 'unread' };

const NO_PRICE = { reading: 'Reading the price', unread: 'No price right now' } as const;

interface Lookup {
  valid?: boolean;
  symbol?: string;
  name?: string | null;
  price?: number | null;
  currency?: string | null;
  changePercent?: number | null;
  asOf?: string | null;
  sessionDate?: string;
  source?: string;
  notFound?: boolean;
  retired?: boolean;
}

export interface TypedNamesRead {
  names: Record<string, TypedName>;
  /** By the symbol the price came back under. Null for a name whose closes could not be read. */
  closes: ClosesBySymbol;
}

async function readName(typed: string): Promise<TypedName> {
  try {
    const response = await requestTickerLookup(typed, false, AbortSignal.timeout(LOOKUP_LIMIT_MS));
    if (!response.ok) return { state: 'unread' };
    const quote = (await response.json()) as Lookup;
    if (quote.retired) return { state: 'none', words: NOT_COVERED };
    if (quote.notFound) return { state: 'none', words: 'No listing found, so check the letters' };
    if (!quote.valid || typeof quote.price !== 'number' || !(quote.price > 0) || !quote.currency) return { state: 'unread' };
    const symbol = quote.symbol || typed;
    const pct = typeof quote.changePercent === 'number' && Number.isFinite(quote.changePercent) ? quote.changePercent : null;
    const placed = pct === null ? null : moveWithDay(formatSignedPercent(pct), dayOfMove({ symbol, sessionDate: quote.sessionDate, asOf: quote.asOf }));
    return {
      state: 'priced',
      symbol,
      ...(quote.name && quote.name !== symbol ? { company: quote.name } : {}),
      price: formatSharePrice(quote.price, quote.currency),
      ...(placed ? { move: placed.text } : {}),
      tone: pct === null || !placed?.known || pct === 0 ? 'flat' : pct > 0 ? 'up' : 'down',
      dayed: placed?.known === true,
      from: { symbol, priceAsOf: quote.asOf, priceSessionDate: quote.sessionDate, priceSource: quote.source },
    };
  } catch {
    return { state: 'unread' };
  }
}

/**
 * The typed names with their prices, from the two public price reads the app already has. Each sends the ticker alone:
 * no address, no topic and nothing that says who is asking. A name is asked for once, and again only after a read that
 * failed. What the form saves does not wait for this and does not change with it.
 */
export function useTypedNames(symbols: readonly string[], on: boolean): TypedNamesRead {
  const key = symbols.join(',');
  const [names, setNames] = useState<TypedNamesRead['names']>({});
  const [closes, setCloses] = useState<ClosesBySymbol>({});
  const asked = useRef(new Set<string>());

  useEffect(() => {
    if (!on || !key) return;
    const timer = setTimeout(() => {
      const fresh = key.split(',').filter((typed) => !asked.current.has(typed));
      if (fresh.length === 0) return;
      for (const typed of fresh) asked.current.add(typed);
      setNames((was) => ({ ...was, ...Object.fromEntries(fresh.map((typed) => [typed, { state: 'reading' as const }])) }));
      const reads = fresh.map(async (typed) => {
        const name = await readName(typed);
        if (name.state === 'unread') asked.current.delete(typed);
        setNames((was) => ({ ...was, [typed]: name }));
        return name.state === 'priced' ? [name.symbol] : [];
      });
      void Promise.all(reads).then(async (read) => {
        const priced = [...new Set(read.flat())].sort();
        if (priced.length === 0) return;
        const found = await requestHoldingCloses(priced.join(','), '1y');
        setCloses((was) => ({ ...was, ...Object.fromEntries(priced.map((symbol) => [symbol, found?.[symbol] ?? null])) }));
      });
    }, TYPING_REST_MS);
    return () => clearTimeout(timer);
  }, [key, on]);

  return { names, closes };
}

/** Each priced name's month as percent changes on one scale, with the days and the scale in words. */
function monthLines(symbols: readonly string[], closes: ClosesBySymbol) {
  const lines = new Map<string, Array<number | null>>();
  const days: string[] = [];
  for (const symbol of symbols) {
    const series = closes[symbol];
    if (!series) continue;
    const points = series.dates.map((date, place) => ({ date, value: series.closes[place] ?? 0 })).filter(({ value }) => value > 0);
    const month = pointsWithin(points, LINE_DAYS);
    if (month.length < 2) continue;
    lines.set(symbol, percentFromStart(month.map(({ value }) => value)));
    days.push(month[0]!.date, month.at(-1)!.date);
  }
  days.sort();
  const range = oneScale([...lines.values()]);
  const span = days.length ? lineSpanWords(days[0]!, days.at(-1)!) : null;
  return { lines, range, words: span && `Lines show ${span}${range ? `, ${lineRangeWords(range)}` : ''}` };
}

/**
 * The names as rows with a price, the day's move and a month's line (circle-subscribe-v3.html, frame 2). A row keeps
 * its line's room while the closes are read, so nothing moves when they come in.
 */
export function TypedNames({ symbols, read: { names, closes } }: { symbols: readonly string[]; read: TypedNamesRead }) {
  const rows = symbols.flatMap((typed) => (names[typed] ? [{ typed, name: names[typed] }] : []));
  if (rows.length === 0) return null;
  const priced = rows.flatMap(({ name }) => (name.state === 'priced' ? [name.symbol] : []));
  const { lines, range, words } = monthLines(priced, closes);
  // Each price's day is in its move. Where one has no move to say it, the credit names the closes instead.
  const read = rows.flatMap(({ name }) => (name.state === 'priced' ? [name] : []));
  const froms = read.map((name) => name.from);
  const credit = read.every((name) => name.dayed) ? null : pricedRowWords(froms, undefined, 'Prices');
  const waiting = rows.some(({ name }) => name.state === 'reading') || priced.some((symbol) => closes[symbol] === undefined);
  return (
    <section aria-label="Names you typed" aria-busy={waiting || undefined} className="terminal-panel rounded-panel px-[16px]">
      {/* Under 360px a row has no room for its line, so the card says nothing of lines there. */}
      {words || waiting ? <p className="min-h-[30px] pt-[12px] text-small text-ink-2 max-[359px]:hidden">{words}</p> : null}
      <ul>
        {rows.map(({ typed, name }) => {
          if (name.state !== 'priced') {
            return <TickerRow key={typed} symbol={typed} company={name.state === 'none' ? name.words : NO_PRICE[name.state]} value="" />;
          }
          const line = lines.get(name.symbol);
          return (
            <TickerRow
              key={typed}
              symbol={name.symbol}
              company={name.company}
              value={name.price}
              sub={name.move}
              subTone={name.tone}
              spark={<span className="flex h-[24px] w-[44px] shrink-0 max-[359px]:hidden">{line ? <Spark values={line} range={range} /> : null}</span>}
            />
          );
        })}
      </ul>
      {priced.length > 0 ? <p className="pb-[12px] text-small text-ink-3">{credit ?? `Prices: ${priceSources(froms)}`}</p> : null}
    </section>
  );
}
