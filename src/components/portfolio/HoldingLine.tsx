'use client';

/**
 * The share's own line against the price paid, on a holding once it is opened (portfolio-holding-v3.html): the period
 * switch, the line in the colour the holding keeps on Portfolio, the price paid dashed with the space between washed
 * green where the share is above it and red where it is below, and a mark where it was bought and on each dividend's
 * ex-date. What it draws is worked out in `@/lib/holding-line`; this asks for the prices and places kit pieces.
 *
 * It asks for the same prices and dividends as the page's own cards, under the same key, so they are read once. Under
 * a row on a laptop it asks for nothing until that row is first opened.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { HandsOver } from '@/components/HandsOver';
import { useRetryFocus } from './useRetryFocus';
import { Action, TextAction } from '@/components/ScreenKit';
import { KeptRoom } from '@/components/ScreenKitCards';
import { ChartKeys, PinKeys, seriesSlots, type ChartKey, type SeriesSlot } from '@/components/ScreenKitCharts';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { useRowOpen } from '@/components/ScreenKitOpen';
import { PriceChart } from '@/components/ScreenKitPrice';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { formatSharePrice } from '@/lib/format';
import {
  holdingLineLabel,
  holdingLineMarks,
  holdingLineWords,
  holdingPriceLine,
  NO_LONGER_COVERED,
  noHoldingLineWords,
  paidAgainst,
  paidAShare,
  paidKeyWords,
  type HoldingLineMark,
} from '@/lib/holding-line';
import { firstSpan, footDays } from '@/lib/portfolio-first-card';
import { namesBySize, rangeFor, type ClosesBySymbol, type LineSpan } from '@/lib/portfolio-lines';
import { currencyOf, hasCost } from '@/lib/portfolio-totals';
import { holdingsKey, requestHoldingActions, type ActionsBySymbol } from '@/lib/request-holding-actions';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { PortfolioHolding } from '@/types/scanner';

const SPANS: Array<{ value: LineSpan; label: string }> = [
  { value: '1W', label: '1W' },
  { value: '1M', label: '1M' },
  { value: '1Y', label: '1Y' },
  { value: 'Bought', label: 'Since bought' },
];

const SMALL = 'text-xs text-ink-3';

interface Props {
  holding: PortfolioHolding;
  /** Every holding on the page, as its cards are given them: the order gives each name its colour, and the key the shared read. */
  book: PortfolioHolding[];
  account: boolean;
  /** Offers the way to add the price paid where none is saved. Left out for a holding nobody can change. */
  canEdit?: boolean;
  /** Look around's sample, which is nobody's own holding: then nothing here says "you". */
  sample?: boolean;
}

interface Read {
  wanted: string;
  closes: ClosesBySymbol | null;
  actions: ActionsBySymbol | null;
  rate: number | null;
}

/** The chart, its keys and the lines under it. Also drawn unseen, with what is expected, to keep the card's room. */
function Picture({ symbol, slot, prices, marks, days, label, paid, pins, sign, children }: {
  symbol: string;
  slot: SeriesSlot;
  prices: number[];
  marks: number[];
  days: string[];
  label: string;
  /** The price paid, where it is drawn: its place, and its name in the key ("Price you paid, US$100.00"). */
  paid: { price: number; name: string } | null;
  pins: HoldingLineMark[];
  /** Put before each price down the side. */
  sign: string;
  children?: ReactNode;
}) {
  const keys: ChartKey[] = [{ name: symbol, slot }];
  if (paid) keys.push({ name: paid.name, slot: 'index' });
  return (
    <>
      <PriceChart
        tall={176}
        slot={slot}
        points={prices}
        marks={marks}
        markWords={(mark) => `${sign}${markWords(mark, marks)}`}
        against={paid?.price}
        pins={pins}
        days={days}
        label={label}
      />
      <div className="flex flex-wrap gap-x-[12px] gap-y-[4px]">
        <ChartKeys label="Lines in the chart" keys={keys} />
        <PinKeys label="Marks on the line" kinds={pins.map(({ kind }) => kind)} />
      </div>
      {children}
      <p className={`mt-[4px] ${SMALL}`}>Daily closes: Yahoo Finance</p>
    </>
  );
}

function OpenedLine({ holding, book, account, canEdit = false, sample = false }: Props) {
  const { symbol } = holding;
  const [span, setSpan] = useState<LineSpan>(() => firstSpan([holding]));
  const held = holdingsKey(book.length > 0 ? book : [holding]);
  const range = rangeFor(span);
  const [attempt, setAttempt] = useState(0);
  const wanted = `${attempt}:${range}:${held}:${account ? 'account' : 'device'}`;
  const [read, setRead] = useState<Read | null>(null);
  useEffect(() => {
    let live = true;
    // All three before anything is drawn, so no mark arrives after the line and its colour never changes.
    Promise.all([requestHoldingCloses(held, range), requestHoldingActions(held, account), requestPortfolioFrame()]).then(([closes, actions, market]) => {
      if (live) setRead({ wanted, closes, actions, rate: market?.audPerUsd ?? null });
    });
    return () => {
      live = false;
    };
  }, [held, range, account, wanted]);

  const ready = read?.wanted === wanted ? read : null;
  const retry = useRetryFocus(!ready, symbol + ':' + span);
  const again = () => {
    retry.begin();
    setAttempt(previous => previous + 1);
  };
  // The colour this name has on the page's own pictures: the same order, by size at the day's rate.
  const slot: SeriesSlot = seriesSlots(namesBySize(book, ready?.rate ?? null)).get(symbol) ?? 'other';
  const currency = currencyOf(holding);
  const sign = currency === 'USD' || currency === 'AUD' ? '$' : '';
  const paid = paidAShare([holding]);
  const paidText = paid ? `${formatSharePrice(paid.price, currency)}${paid.fees ? ' with fees' : ''}` : null;
  const noCost = !hasCost(holding);

  let answer: ReactNode = null;
  if (ready) {
    const { line, why } = ready.closes ? holdingPriceLine([holding], ready.closes, span) : { line: null, why: 'closes' as const };
    if (!line) {
      answer = (
        <div data-no-holding-line className="grid gap-[2px] text-sub text-ink-2">
          {(holding.retired ? NO_LONGER_COVERED : noHoldingLineWords(why ?? 'closes', span, sample)).map((words) => <p key={words}>{words}</p>)}
          {!holding.retired && ready.closes === null ? (
            <div data-price-retry className="mt-[8px]"><Action quiet wide onClick={again}>Try again</Action></div>
          ) : null}
        </div>
      );
    } else {
      const where = paid ? paidAgainst(line.prices, paid.price) : null;
      const drawn = paid && paidText && where === 'on' ? { price: paid.price, text: paidText, name: paidKeyWords(paidText, sample) } : null;
      const every = drawn ? [...line.prices, drawn.price] : line.prices;
      const { marks: pins, words: unmarked } = holdingLineMarks([holding], ready.actions, line, span);
      const words = [...holdingLineWords(line, span, paidText && where ? { text: paidText, where } : null, sample), ...unmarked];
      if (noCost) words.push('No price paid is saved for this holding.');
      answer = (
        <Picture
          symbol={symbol}
          slot={slot}
          prices={line.prices}
          marks={priceMarks(Math.min(...every), Math.max(...every))}
          days={footDays(line.days)}
          label={holdingLineLabel(symbol, currency, line, span, drawn?.text ?? null, pins, sample)}
          paid={drawn}
          pins={pins}
          sign={sign}
        >
          <div className="mt-[4px] grid gap-[2px]">
            {words.map((sentence) => <p key={sentence} className={SMALL}>{sentence}</p>)}
          </div>
        </Picture>
      );
    }
  }

  // What the card is expected to hold, laid out unseen, so nothing under it moves when the prices arrive.
  const expected: HoldingLineMark[] = [...(span === 'Bought' && holding.purchaseDate ? [{ at: 0, kind: 'buy' as const }] : []), { at: 1, kind: 'dividend' as const }];
  return (
    <section ref={retry.section} tabIndex={-1} aria-label={`Price history for ${symbol}`} data-holding-line={symbol} className="grid min-w-0 gap-[8px]" aria-busy={ready ? undefined : true}>
      <SpanSwitch label={`Period for ${symbol}`} value={span} onChange={setSpan} options={SPANS} />
      <KeptRoom
        reading={ready ? null : 'Reading the daily prices'}
        shape={
          <Picture symbol={symbol} slot={slot} prices={[1, 2]} marks={[2, 1]} days={[]} label="" paid={paid && paidText ? { price: 1, name: paidKeyWords(paidText, sample) } : null} pins={expected} sign="">
            <div className="mt-[4px] grid gap-[2px]">
              <p className={SMALL}>&nbsp;</p>
              {noCost ? <p className={SMALL}>&nbsp;</p> : null}
            </div>
          </Picture>
        }
      >
        {answer}
      </KeptRoom>
      {canEdit && noCost ? (
        <HandsOver to="edit-holding" symbol={symbol} className="inline-flex">
          <TextAction href="/holdings" label="Add the price you paid" ariaLabel={`Add the price you paid for ${symbol}`} />
        </HandsOver>
      ) : null}
    </section>
  );
}

/** True once the row this sits in has been opened, and from the start outside one: what is under a row asks for nothing before that, and is kept after. */
export function useOnceOpen(): boolean {
  const open = useRowOpen();
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);
  return seen || open;
}

export function HoldingLine(props: Props) {
  return useOnceOpen() ? <OpenedLine {...props} /> : null;
}
