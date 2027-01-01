import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, FileCheck } from 'lucide-react';
import type { SignalRow } from '@/types/scanner';
import type { TickerIntelProps } from '@/components/tickers/TickerInsightsPanel';
import { TickerNews } from '@/components/tickers/TickerNews';
import { TickerLeadChart } from '@/components/tickers/TickerLeadChart';
import type { NextResultsRow } from '@/components/tickers/next-results';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { SessionOpenNote } from '@/components/tickers/SessionOpenNote';
import { JumpRow, type Jump } from '@/components/tickers/JumpRow';
import { TickerActions } from '@/components/tickers/TickerActions';
import { RiskCard, type Risk } from '@/components/ScreenKitCards';
import { TryWithPretendMoney } from '@/components/practice/TryWithPretendMoney';
import { TryRow } from '@/components/practice/TryRow';
import { PriceSourceLine } from '@/components/tickers/PriceSourceLine';
import { TickerLogo } from '@/components/TickerLogo';
import { CannotTry } from '@/components/practice/CannotTry';
import { WhyOneToWatch } from '@/components/tickers/WhyOneToWatch';
import { scanReasons } from '@/components/tickers/scan-reasons';
import { HeadlineFigure, ICON, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { dayChangeLine, lateNotice, priceNote, priceText, readNotice, unreadPrice, priceTime } from '@/lib/ticker-screen';
import { whyNotTry } from '@/lib/trading/can-try';

/**
 * The ticker page: who, the price, the two buttons with the pretend trade under them (or, for a name with reasons, as a
 * row under those, beside the lesson on the first), why it is one to watch with
 * Lyra's score (its row opens to the band, the read and what moves it), how it is doing, news, what is new, the reader's book,
 * a row to More about and one source line. What the page leaves off is one tap deeper, on More
 * about (the who row and the last row open it): the setup read with what triggered it, what is missing and the risks, and the
 * figures behind the score with their source controls (mockups/ticker-v3.html, approved 24 Dec 2026; they are
 * `SetupReadPanel` and `ScoreFiguresPanel` in tickers/ScoreDetail.tsx).
 */
interface TickerDetailProps {
  signal: SignalRow;
  /** The reader's holding or watch rule, when there is one. */
  book?: ReactNode;
  /** "Your position" for a phone, straight under the price (v4-06). On a laptop it is the first card of `book`. */
  position?: ReactNode;
  /** The next results day of a name the reader holds or watches, on the price card (v4-14). */
  results?: NextResultsRow;
  /** Whether the reader holds or watches the name, so the row of jumps has Yours. */
  yours?: boolean;
  /** Live-or-sample news + calendar context, resolved server-side by the page. */
  intel: Omit<TickerIntelProps, 'signal'>;
  /** Whether the name is on the account's watchlist (a list kept on the device is read in the browser). */
  watching?: boolean;
  /** Whether to offer the trade check: the reader has a holding, so Portfolio has the check to open. */
  tradeCheck?: boolean;
  /** The clock the notes are read against; a test passes a fixed one. */
  now?: Date;
  /** The live engine's year of daily closes, for the price card's last month; absent when it was not read. */
  series?: DailyPriceSeries;
  /** The closes the chart's year is measured from, when `series` starts after them; they arrive after the page (`closesBefore`). */
  earlier?: Promise<DailyPriceSeries['points']>;
  /** "What could go wrong", under the price (v3 review, money screens, 1); absent for a sample row, which has no real closes. */
  risks?: Risk[];
  /** "For your goal" (goal-everything-v3.html), after the reasons on phones and under the buttons on laptops: what this share would mean for a signed-in reader's goal. */
  goal?: ReactNode;
  /** "How much Lyra has read" (evidence-coverage-v3.html), straight after the reasons; absent for a sample row. */
  evidence?: ReactNode;
  /** What the company does (ticker-v3.html), read by the page; absent for a sample row. */
  whatItDoes?: ReactNode;
  /** The "Who runs it" and "How it makes money" cards. On a phone they follow what the company does; on a laptop they are in the right column. */
  whoRunsIt?: ReactNode;
  /** "Where it sits", drawn between those two. */
  whereItSits?: ReactNode;
  /** "Its suppliers and customers" (company-page-supply-v3.html), straight after where it sits; absent for a sample row. */
  supply?: ReactNode;
  /** "Fair-value estimate" (stock-fair-value-marks-v3.html), drawn after it; absent while its switch is off. */
  fairValue?: ReactNode;
  /** The price among the other companies' (free-cash-and-price-spread-v3.html), after what it is worth; absent for a name that is not compared. */
  priceSpread?: ReactNode;
  money?: ReactNode;
  /** "The score over time" (company-page-dots-v3.html), under the score; absent for a sample row, and not drawn while the name has no new price. */
  scoreLine?: ReactNode;
  /** The "How it is doing" card (ticker-v3.html), read by the page; absent for a sample row, which has no real closes. */
  doing?: ReactNode;
  /** "News this week" (news-against-usual-v3.html): this week's stories against the name's usual week. It draws nothing for a name that is not counted. */
  newsUsual?: ReactNode;
  /** "In the news" with its count (news-coverage-v3.html). It takes the place of `newsUsual` and the headlines' own card. */
  newsTalk?: ReactNode;
  /** The "What is new" card (ticker-v3.html), read by the page; it draws nothing when the name has no dated item. */
  whatIsNew?: ReactNode;
  /** The tags of "Why it is one to watch" with a contract and an insider's purchase put first; without it the scan's own show. */
  watchTags?: ReactNode;
  /** The lesson on the first reason (learn-nudges-v3.html), under the tags of Why it is one to watch. */
  lesson?: ReactNode;
  /** "Ask about this", the last row of Why it is one to watch; left out, the card has none. */
  ask?: ReactNode;
  /** An account's own checked price level for this name, for the chart; on Solo the chart reads the device's. */
  chartLevel?: number;
  /** What the reader paid a share, when it can be said as one price (`pricePaid`). */
  paid?: number | null;
  /** The source line with the sources of What is new's rows added; without it the line names the prices only. */
  sourceLine?: ReactNode;
}

export function TickerDetail({ signal, intel, book, position, results, yours = false, watching = false, tradeCheck = false, now, series, earlier, chartLevel, paid, risks = [], goal, evidence, whatItDoes, whoRunsIt, whereItSits, supply, fairValue, priceSpread, money, scoreLine, doing, newsUsual, newsTalk, whatIsNew, watchTags, lesson, ask, sourceLine }: TickerDetailProps) {
  const mode = intel.pageMode;
  const unread = unreadPrice(signal, mode);
  // No new price: said first, before the price, and no move is shown, because it would be an older day's.
  const late = lateNotice(signal, now);
  const change = unread || late ? null : dayChangeLine(signal, mode);
  // An unread price is said inside the price card, under the last one; any other trouble stays above it.
  const notice = unread || late ? null : readNotice(signal, mode, now);
  // The practice account's own rule, so the button is never offered where it would be refused. The sample's days are
  // made up, so they are not held against it: its button opens on Sign in.
  const why = whyNotTry(signal, signal.symbol, now ?? new Date());
  const notTried = mode === 'demo' && (why?.kind === 'late' || why?.kind === 'no_day') ? null : why;
  // Offered once: a name with reasons has the trial as a row under them, any other keeps the button under the two buttons.
  const tryInCard = !notTried && scanReasons(signal, mode === 'solo').length > 0;
  // Only the parts this name has. A part that turns out to have nothing to say sends the reader to the next best place,
  // and in the end to the More about row, which opens everything Lyra has.
  const jumps: Jump[] = [
    { name: 'Price', to: ['price'] },
    { name: 'Why', to: ['why'] },
    ...(whatItDoes ? [{ name: 'Business', to: ['business', 'who-runs', 'more'] }] : []),
    ...(money ? [{ name: 'Money', to: ['money', 'more'] }] : []),
    { name: 'News', to: ['news', 'new', 'more'] },
    ...(yours ? [{ name: 'Yours', to: ['position', 'yours', 'more'] }] : []),
  ];
  return (
    // A column and not a grid, so the row of jumps can stay in view past its own place. Every place to land stops clear of
    // the top bar (65px), that row (45px) and the 12px between cards.
    <section className="flex flex-col gap-[12px] [&_[data-jump]]:scroll-mt-[calc(122px+env(safe-area-inset-top))] [&_[data-jump]]:outline-none">
      {/* ticker-v3.html's order on a phone: who, the row of jumps (v4-13), the price with its dated chart (v3 review) and the next results day, your position (v4-06), what could go wrong, the two buttons, the pretend trade, why it is one to watch with the score, the score over time,
          how much Lyra has read, what the company does, who runs it, where it sits, its fair-value estimate, its price among the others, how it makes money, how it is doing, news this week against usual, news, what is new, the rest of your book, More about, the source line. That is the DOM order, so
          the keyboard and a screen reader meet it as a phone shows it. On a laptop it is two columns under the
          name: the price and the reading on the left; the buttons, your position, who runs it, where it sits, its fair-value estimate, its price among the others, how it makes money, More about and the source line on
          the right. The price card spans the buttons' row and the one under it, so a tall price card grows that
          row and never the buttons', and each column's cards stay 12px apart. */}
      {/* The who row opens More about this name, with the kit's chevron; Back there returns here. */}
      <Link href={`/tickers/${encodeURIComponent(signal.symbol)}/more`} prefetch={false} className="flex min-h-11 items-center gap-[12px]" data-testid="ticker-who">
        <TickerLogo symbol={signal.symbol} companyName={signal.companyName} size={44} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[20px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">{signal.symbol}</h1>
          <p className="break-words text-[14px] text-ink-3">{signal.companyName}</p>
        </div>
        <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </Link>
      <JumpRow jumps={jumps} />
      <div
        className="grid gap-[12px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-[16px]"
        data-testid="ticker-screen"
      >
        <div className="grid min-w-0 gap-[12px] lg:col-start-1 lg:row-span-2 lg:row-start-1" data-testid="ticker-quote" data-jump="price">
          {late ? <Notice kind="caution" headline={late.headline} lines={late.lines} /> : null}
          {notice ? <Notice kind="trouble" headline={notice.headline} facts={notice.facts} /> : null}
          <section aria-label="Price" data-testid="ticker-price" className="terminal-panel rounded-panel p-[16px]">
            <HeadlineFigure label="Price" value={priceText(signal, mode)} change={change?.text} tone={change?.tone} note={(unread ? unread.note : priceNote(signal, mode, now)) ?? undefined} />
            {/* The dated chart leads the page (v3 review, money screens, 2); an unread or late price draws no chart under it. */}
            {unread || late ? null : <TickerLeadChart symbol={signal.symbol} series={series} earlier={earlier} solo={mode === 'solo'} accountLevel={chartLevel} paid={paid} dayChangePct={change && change.text !== '-' ? signal.priceChange1d : undefined} />}
            {unread && !late ? (
              <div className="mt-[16px]">
                <Notice kind="caution" headline={unread.headline} lines={unread.lines} />
              </div>
            ) : null}
            {results ? (
              <div className="mt-[12px] border-t border-line" data-testid="ticker-results">
                <ul><PlainRow tall name="Next results" value={results.value} second={results.second} /></ul>
                {results.source ? <p className="text-small leading-[1.4] text-ink-3">{results.source}</p> : null}
              </div>
            ) : null}
            {late ? null : <SessionOpenNote open={signal.priceFinal === false} behind={signal.priceBehind === true} scoredThrough={signal.scoredThrough} />}
          </section>
          {position ? <div className="min-w-0 lg:hidden" data-testid="ticker-position-phone" data-jump="position">{position}</div> : null}
          <RiskCard risks={risks} />
        </div>
        <div className="grid min-w-0 gap-[8px] lg:col-start-2 lg:row-start-1" data-testid="ticker-buttons">
          <TickerActions symbol={signal.symbol} watching={watching} mode={mode} check={tradeCheck} />
          {tryInCard ? null : !notTried ? <TryWithPretendMoney key={signal.symbol} symbol={signal.symbol} cameFrom="stock_page" /> : signal.sample ? null : <CannotTry why={notTried} />}
        </div>
        <div className="grid min-w-0 gap-[12px] lg:col-start-1 lg:row-start-3" data-testid="ticker-reading">
          <div data-testid="ticker-score" data-jump="why" className="min-w-0">
            <WhyOneToWatch
              signal={signal}
              mode={mode}
              tags={watchTags}
              ask={ask}
              nudges={
                <>
                  {lesson}
                  {tryInCard ? <TryRow key={signal.symbol} symbol={signal.symbol} cameFrom="stock_page" /> : null}
                </>
              }
            />
          </div>
          {/* A late name has no score for now, so its past ones are not drawn under those words. */}
          {late ? null : scoreLine}
          {evidence ? <div className="min-w-0 empty:hidden" data-testid="ticker-evidence">{evidence}</div> : null}
          {goal ? <div className="min-w-0 lg:hidden" data-testid="ticker-goal-phone">{goal}</div> : null}
          {whatItDoes ? <div className="min-w-0 empty:hidden" data-jump="business">{whatItDoes}</div> : null}
          {/* The drawing puts these two in the left order on a phone and in the right column on a laptop: one copy is always hidden. */}
          {whoRunsIt ? <div className="min-w-0 empty:hidden lg:hidden" data-testid="ticker-who-runs-phone" data-jump="who-runs">{whoRunsIt}</div> : null}
          {whereItSits ? <div className="min-w-0 empty:hidden lg:hidden" data-testid="ticker-where-phone">{whereItSits}</div> : null}
          {supply ? <div className="min-w-0 empty:hidden lg:hidden" data-testid="ticker-supply-phone">{supply}</div> : null}
          {fairValue ? <div className="min-w-0 empty:hidden lg:hidden" data-testid="ticker-fair-value-phone">{fairValue}</div> : null}
          {priceSpread ? <div className="min-w-0 empty:hidden lg:hidden" data-testid="ticker-price-spread-phone">{priceSpread}</div> : null}
          {money ? <div className="min-w-0 empty:hidden lg:hidden" data-testid="ticker-money-phone" data-jump="money">{money}</div> : null}
          {doing}
          <div className="grid min-w-0 gap-[12px] empty:hidden" data-jump="news">
            {newsTalk ?? (
              <>
                {newsUsual}
                <TickerNews signal={signal} {...intel} />
              </>
            )}
          </div>
          {whatIsNew ? <div className="min-w-0 empty:hidden" data-jump="new">{whatIsNew}</div> : null}
        </div>
        <div className="grid min-w-0 gap-[12px] lg:col-start-2 lg:row-span-2 lg:row-start-2" data-testid="ticker-yours">
          {goal ? <div className="min-w-0 max-lg:hidden" data-testid="ticker-goal-laptop">{goal}</div> : null}
          <div data-book data-jump="yours" className="min-w-0 empty:hidden">{book}</div>
          {whoRunsIt ? <div className="min-w-0 empty:hidden max-lg:hidden" data-testid="ticker-who-runs-laptop" data-jump="who-runs">{whoRunsIt}</div> : null}
          {whereItSits ? <div className="min-w-0 empty:hidden max-lg:hidden" data-testid="ticker-where-laptop">{whereItSits}</div> : null}
          {supply ? <div className="min-w-0 empty:hidden max-lg:hidden" data-testid="ticker-supply-laptop">{supply}</div> : null}
          {fairValue ? <div className="min-w-0 empty:hidden max-lg:hidden" data-testid="ticker-fair-value-laptop">{fairValue}</div> : null}
          {priceSpread ? <div className="min-w-0 empty:hidden max-lg:hidden" data-testid="ticker-price-spread-laptop">{priceSpread}</div> : null}
          {money ? <div className="min-w-0 empty:hidden max-lg:hidden" data-testid="ticker-money-laptop" data-jump="money">{money}</div> : null}
          <div data-testid="ticker-about-row" data-jump="more">
            <ListCard label={`More about ${signal.symbol}`}>
              <PlainRow tall chevron icon={FileCheck} name={`More about ${signal.symbol}`} second="Every figure, filing and trade" href={`/tickers/${encodeURIComponent(signal.symbol)}/more`} />
            </ListCard>
          </div>
          <div data-testid="ticker-source" className="min-w-0">
            {sourceLine ?? <PriceSourceLine {...priceTime(signal, mode, now)} now={now} />}
          </div>
        </div>
      </div>
    </section>
  );
}
