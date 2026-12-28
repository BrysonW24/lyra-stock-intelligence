'use client';

/**
 * "What if you sold some?" for one holding, opened over Portfolio's own list at any width
 * (holding-what-if-sell-v3.html): what a tenth, a fifth or a half would free, the gain before tax, the 12 month date,
 * the name's share of the shares held now and after against the reader's limit, and where the price has been over the
 * year. It is a what-if from the reader's own numbers: nothing is placed and no line says to sell. The sums are in
 * `@/lib/what-if-sell`; this reads the exchange rate and the year's prices and places kit pieces.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { HandsOver } from '@/components/HandsOver';
import { LogoTile } from '@/components/LogoTile';
import { SKELETON } from '@/components/phone/Figure';
import { Action, ICON, ListCard, Notice, PlainRow, SourceLine, Tag } from '@/components/ScreenKit';
import { KeptRoom, StatTiles } from '@/components/ScreenKitCards';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { ProgressTrack, TrackKey } from '@/components/ScreenKitTracks';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { CGT_SOURCE_LINES } from '@/lib/cgt';
import { formatSharePrice } from '@/lib/format';
import { howItWorks } from '@/lib/how-it-works-links';
import { dayLabel } from '@/lib/local-day';
import { RATES_CREDIT } from '@/lib/market/aud-per-usd';
import { dayOfWeekWords, footDays } from '@/lib/portfolio-first-card';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { ADD_PURCHASE_DATE_HREF, currencyOf, hasCost } from '@/lib/portfolio-totals';
import { holdingsKey } from '@/lib/request-holding-actions';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { OneNameLimit } from '@/lib/size-limit';
import {
  NO_SHARE_LINE, SELL_PARTS, drawnLevels, levelRows, levelsLabel, oneShareAfter, oneShareWords, priceLevels, sellSum, sellWords, taxDate,
  type SellPart,
} from '@/lib/what-if-sell';
import type { PortfolioHolding } from '@/types/scanner';

const WHAT_IF = 'what-if:';
/** The history entry's name for one holding's what-if, beside the holdings' own keys and a name's fall. */
export const whatIfKey = (holdingKey: string) => `${WHAT_IF}${holdingKey}`;
export const whatIfOf = (key: string | null) => (key?.startsWith(WHAT_IF) ? key.slice(WHAT_IF.length) : null);

const CARD = 'terminal-panel min-w-0 rounded-panel p-4';
const TITLE = 'text-body font-[650] text-ink';
const SMALL = 'text-xs text-ink-3';
const PARTS = SELL_PARTS.map((part) => ({ value: String(part), label: `${part}%` }));

/**
 * The way into a holding's what-if: one row, the whole of it a button. Back brings the keyboard to it again.
 * `card` gives it a card of its own, on the holding's page; without it, it is a row inside the opened holding.
 */
export function WhatIfRow({ symbol, holdingKey, card = false, onOpen }: { symbol: string; holdingKey: string; card?: boolean; onOpen: (key: string) => void }) {
  const key = whatIfKey(holdingKey);
  return (
    <div data-what-if-row={symbol} className={`relative flex min-h-[52px] items-center gap-[12px] ${card ? 'terminal-panel rounded-card px-[16px]' : ''}`}>
      <div className="min-w-0 flex-1 py-[8px]">
        <p className="text-body font-semibold text-ink">What if you sold some?</p>
        <p className="text-xs text-ink-3">What it would free, the gain and the tax date</p>
      </div>
      <ChevronRight aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      <button
        type="button"
        data-open-holding={key}
        onClick={() => onOpen(key)}
        className="absolute inset-0 rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-focus"
      >
        <span className="sr-only">What if you sold some {symbol}</span>
      </button>
    </div>
  );
}

/** The year's prices with the levels on them, the rows that say what each level is, and the way to an alert. */
function Levels({ holding, held, todayIso }: { holding: PortfolioHolding; held: string; todayIso: string }) {
  const { symbol } = holding;
  const currency = currencyOf(holding);
  const [read, setRead] = useState<{ held: string; closes: ClosesBySymbol | null } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    // A read that failed is not kept by the request, so asking again is a new read.
    requestHoldingCloses(held, '1y').then((closes) => {
      if (live) setRead({ held, closes });
    });
    return () => {
      live = false;
    };
  }, [held, turn]);

  const ready = read?.held === held ? read : null;
  const levels = ready ? priceLevels(ready.closes?.[symbol]) : null;
  const rows = levels ? levelRows(holding, levels, todayIso) : [];
  const lines = levels ? drawnLevels(holding, levels).lines : [];
  const drawn = levels ? [...levels.closes, ...lines.map(({ price }) => price)] : [];
  // The scale holds the year's closes and every line drawn on them.
  const marks = levels ? priceMarks(Math.min(...drawn), Math.max(...drawn)) : [];

  return (
    <div className="grid min-w-0 content-start gap-[12px]" data-what-if-levels={symbol}>
      <section className={CARD} aria-label="Price levels, and what each is" aria-busy={ready ? undefined : true}>
        <h2 className={TITLE}>Price levels, and what each is</h2>
        <div className="mt-[2px] text-sub text-ink-2">
          <p>Where the price has been.</p>
          <p>Not where it will go.</p>
        </div>
        <div className="mt-[12px]">
          <KeptRoom
            reading={ready ? null : 'Reading the daily prices'}
            shape={
              <>
                <PriceChart points={[1, 2]} marks={[2, 1]} markWords={() => ''} label="" />
                <p className={SMALL}>&nbsp;</p>
              </>
            }
          >
            {levels ? (
              <>
                {/* Each line has its short name in the margin; the rows under the chart say what it is and its price. */}
                <PriceChart
                  points={levels.closes}
                  marks={marks}
                  markWords={(mark) => markWords(mark, marks)}
                  levels={lines}
                  days={footDays(levels.days)}
                  label={levelsLabel(symbol, currency, levels)}
                />
                <p className={SMALL}>Daily closes over the last year, to {dayOfWeekWords(levels.days[levels.days.length - 1]!)}: Yahoo Finance</p>
              </>
            ) : ready ? (
              <div data-no-levels className="grid gap-[12px]">
                <Notice kind="trouble" headline="The daily prices could not be read" lines={['So no levels are drawn.']} />
                <Action quiet wide onClick={() => { setRead(null); setTurn((last) => last + 1); }}>Try again</Action>
              </div>
            ) : null}
          </KeptRoom>
        </div>
      </section>
      {levels ? (
        <>
          <ListCard label={`Price levels for ${symbol}`}>
            {rows.map(({ name, second }) => <PlainRow key={name} name={name} second={second} tall />)}
          </ListCard>
          {/* The alert form opens on this name. A hand-over carries the name only, so the price is typed there. */}
          <HandsOver to="price-level" symbol={symbol} className="grid">
            <ListCard label={`An alert for ${symbol}`}>
              <PlainRow name="Set an alert" second={`You type the price, such as its high of ${formatSharePrice(levels.high.price, currency)}`} href="/watchlist#watch-rule" chevron tall />
            </ListCard>
          </HandsOver>
        </>
      ) : null}
    </div>
  );
}

export function WhatIfSellPage({ holding, book, base, company, group, limit, todayIso, reading, priceLines = [], backLabel, onBack, onAgain }: {
  holding: PortfolioHolding;
  /** Every holding on the page: the name's share is of all of them, and the year's prices are read under their key. */
  book: PortfolioHolding[];
  /** The reader's own currency, which the book is counted in. */
  base: 'AUD' | 'USD';
  company?: string;
  group?: string;
  limit: OneNameLimit;
  /** YYYY-MM-DD in the reader's own zone. Empty until the page knows it: then no tax date is worked out. */
  todayIso: string;
  /** The holding's price is still being read. */
  reading: boolean;
  /** When the price is from and what the gain leaves out, a sentence each, as the holding's own page says them. */
  priceLines?: string[];
  /** Where Back leads: the holding's own page on a phone, the list on a laptop. */
  backLabel: string;
  onBack: () => void;
  /** Reads the prices again, where they could not be read. */
  onAgain?: () => void;
}) {
  const { symbol } = holding;
  const [part, setPart] = useState<SellPart>(20);
  // Undefined until the rate is read. Null: it could not be, and a book in two currencies then has no share to show.
  const [rate, setRate] = useState<{ audPerUsd: number | null; day: string | null } | undefined>();
  const heading = useRef<HTMLHeadingElement>(null);
  // A new view starts at its top, with a screen reader on its name.
  useEffect(() => {
    document.documentElement.scrollTo?.({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    let live = true;
    requestPortfolioFrame().then((market) => {
      if (live) setRate({ audPerUsd: market?.audPerUsd ?? null, day: market?.rateSession ?? null });
    });
    return () => {
      live = false;
    };
  }, []);

  const { sum, why } = sellSum(holding, part);
  const words = sum ? sellWords(holding, sum) : null;
  const tax = todayIso ? taxDate(holding.purchaseDate, todayIso) : null;
  const share = sum && rate ? oneShareAfter(holding, sum, { holdings: book, base, audPerUsd: rate.audPerUsd }, limit, todayIso) : null;
  const shareWords = share ? oneShareWords(symbol, share) : null;
  const shareHeading = `How much is in ${symbol}?`;
  const noDay = !holding.purchaseDate;
  const noCost = !hasCost(holding);
  const priceDay = holding.priceBarDay ?? holding.priceSessionDate ?? null;
  const under = [company ? symbol : null, group].filter(Boolean).join(' · ');
  // Each on a line of its own, with no full stop, as the kit's foot draws them.
  const foot = ['A what-if from your own numbers', 'Nothing is placed', ...(priceLines.length > 0 ? priceLines : ['Gain is before tax'])].map((line) => ({ text: line.replace(/\.$/, '') }));

  return (
    <div className="mx-auto grid max-w-3xl min-w-0 gap-[12px] pb-28 xl:max-w-none xl:pb-6" data-what-if-sell={symbol}>
      <div className="flex min-w-0 items-center gap-[8px]">
        <button type="button" onClick={onBack} aria-label={backLabel} className="-ml-[12px] grid h-11 w-11 shrink-0 place-items-center text-ink-2">
          <ChevronLeft aria-hidden size={ICON.body} strokeWidth={ICON.stroke} />
        </button>
        <LogoTile symbol={symbol} name={company} size="tile" />
        <div className="min-w-0">
          <h1 ref={heading} tabIndex={-1} className="break-words text-title font-bold leading-tight text-ink outline-none">{company ?? symbol}</h1>
          {under ? <p className="text-sub text-ink-2">{under}</p> : null}
        </div>
      </div>

      {reading ? (
        <section className={CARD} aria-busy aria-label="What if you sold some?">
          <div className="grid gap-[12px]">
            {['h-[20px] w-1/2', 'h-[44px] w-3/5', 'h-[76px] w-full'].map((shape) => <span key={shape} aria-hidden data-skeleton className={`block ${shape} ${SKELETON}`} />)}
            <span className="sr-only">Reading the price</span>
          </div>
        </section>
      ) : !sum || !words ? (
        <div className="grid gap-[12px]" data-no-what-if={why}>
          {why === 'split' ? (
            <Notice kind="caution" headline="The share count is unclear after a split" lines={['So no what-if is worked out.']} />
          ) : (
            <Notice
              kind="trouble"
              headline="The price could not be read"
              lines={['So no what-if is worked out.', ...(priceDay ? [`Last price read ${dayOfWeekWords(priceDay.slice(0, 10))}.`] : [])]}
            />
          )}
          {why === 'price' && onAgain ? <Action wide quiet onClick={onAgain}>Try again</Action> : null}
        </div>
      ) : (
        <div className="grid min-w-0 gap-[12px] xl:grid-cols-2 xl:items-start">
          <div className="grid min-w-0 gap-[12px]">
            {noDay || noCost ? (
              <Notice
                kind="caution"
                headline={noDay && noCost ? `No purchase day or cost saved for ${symbol}` : noDay ? `No purchase day for ${symbol}` : `No cost saved for ${symbol}`}
                lines={[noDay && noCost ? 'So no gain and no tax date can be worked out.' : noDay ? 'So no tax date can be worked out.' : 'So no gain can be worked out.']}
              />
            ) : null}

            <section className={CARD} aria-label="What if you sold some?">
              <div className="flex flex-wrap items-center gap-[8px]">
                <h2 className={TITLE}>What if you sold some?</h2>
                <Tag kind="plain">What-if</Tag>
              </div>
              <div className="mt-[8px]">
                <SpanSwitch label={`How much of ${symbol} to sell`} value={String(part)} onChange={(value) => setPart(Number(value) as SellPart)} options={PARTS} />
              </div>
              <p className="mt-[8px] text-sub text-ink-2" data-what-if-shares>{words.shares}</p>
              <div className="mt-[8px]"><StatTiles tiles={words.tiles} /></div>
              <p className={`mt-[8px] ${SMALL}`}>Before any fee to sell.</p>
            </section>

            {tax ? (
              <section className={CARD} aria-label="Tax date">
                <h2 className={TITLE}>Tax date</h2>
                <p className="mt-[2px] text-sub text-ink-2">{tax.words}</p>
                <div className="mt-[12px]"><ProgressTrack share={tax.share} label={tax.label} /></div>
                <p className="mt-[8px] flex flex-wrap justify-between gap-x-[8px] text-small tabular-nums text-ink-2">
                  <span className="whitespace-nowrap">Bought {tax.from}</span>
                  <span className="ml-auto whitespace-nowrap">12 months {tax.to}</span>
                </p>
                <div className="mt-[8px] grid gap-[2px]">
                  {['Counted from your first buy.', ...tax.rule, ...CGT_SOURCE_LINES].map((line) => <p key={line} className={SMALL}>{line}</p>)}
                </div>
              </section>
            ) : null}

            <section className={CARD} aria-label={shareHeading} aria-busy={rate ? undefined : true}>
              <h2 className={TITLE}>{shareHeading}</h2>
              {share && shareWords ? (
                <>
                  <div className="mt-[8px] grid gap-[12px]">
                    <div>
                      <p className="flex flex-wrap items-baseline justify-between gap-x-[8px] text-sub text-ink-2">
                        Now <b className="whitespace-nowrap font-semibold tabular-nums text-ink">{shareWords.now}</b>
                      </p>
                      <div className="mt-[8px]"><ProgressTrack tone={share.now > share.limit.pct ? 'accent' : 'blue'} share={share.now / share.scale} ticks={[share.limit.pct / share.scale]} label={shareWords.nowLabel} /></div>
                    </div>
                    {share.largestAfter ? (
                      <div>
                        <p className="flex flex-wrap items-baseline justify-between gap-x-[8px] text-sub text-ink-2">
                          After <b className="whitespace-nowrap font-semibold tabular-nums text-ink">{shareWords.after}</b>
                        </p>
                        <div className="mt-[8px]"><ProgressTrack share={share.after / share.scale} ticks={[share.limit.pct / share.scale]} label={shareWords.afterLabel} /></div>
                      </div>
                    ) : <p className="text-sub text-ink-2">No shares would remain after the sale.</p>}
                  </div>
                  <div className="mt-[8px]"><TrackKey>{shareWords.key}</TrackKey></div>
                  <div className="mt-[4px] grid gap-[2px]">
                    {shareWords.lines.map((line) => <p key={line} className={SMALL}>{line}</p>)}
                    {share.converted && rate?.audPerUsd ? (
                      <>
                        <p className={SMALL} data-rate-from>Converted at {rate.audPerUsd} AUD per USD ({RATES_CREDIT.name}{rate.day ? `, ${dayLabel(rate.day)}` : ''})</p>
                        <p className={SMALL}>{RATES_CREDIT.workedShort}</p>
                      </>
                    ) : null}
                  </div>
                </>
              ) : rate ? (
                <p className="mt-[4px] text-sub text-ink-2" data-no-share>{NO_SHARE_LINE}</p>
              ) : (
                <div className="mt-[8px] grid gap-[12px]">
                  {['h-[44px] w-full', 'h-[44px] w-11/12'].map((shape) => <span key={shape} aria-hidden data-skeleton className={`block ${shape} ${SKELETON}`} />)}
                  <span className="sr-only">Reading the exchange rate</span>
                </div>
              )}
            </section>

            {noDay || noCost ? (
              <HandsOver to={noDay ? 'purchase-date' : 'edit-holding'} symbol={symbol} className="grid">
                <Action wide quiet href={ADD_PURCHASE_DATE_HREF}>{noDay && noCost ? 'Add the day and the price' : noDay ? 'Add the day you bought' : 'Add the price you paid'}</Action>
              </HandsOver>
            ) : null}
          </div>
          <Levels holding={holding} held={holdingsKey(book.length > 0 ? book : [holding])} todayIso={todayIso} />
        </div>
      )}
      <SourceLine lines={foot} href={howItWorks('watchlistPortfolio')} />
    </div>
  );
}
