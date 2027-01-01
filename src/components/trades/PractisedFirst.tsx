'use client';

import { Action, ListCard, PlainRow, Tag } from '@/components/ScreenKit';
import { dayOf, indexNames, moveWords, usePretendTrades } from '@/components/track-record/PretendTrades';
import { useTradeNotes } from '@/components/track-record/useTradeNotes';
import { savedDay } from '@/components/trades/trade-day';
import type { TradeLog } from '@/components/trades/TradeRow';
import { didItPayHref } from '@/lib/trading/did-it-pay';
import { REVIEW_PAGE, finishedWords, practiceReview, practiceSoFar, practisedBefore } from '@/lib/trading/paper-reasons';
import type { PretendTrade } from '@/lib/trading/pretend-trades';

/**
 * Practice beside the real trades in the Trade log (practice-why-boxes-v3.html): under a real buy, the practice trade in
 * the same stock that came before it, and at the end the way to Practice review. It says the practice came first and
 * never that it caused the trade. With no match there is no box, and a failed read leaves the log as it is.
 */

/** The practice trade to show under each real buy, by the buy's id: the first buy of a stock after it, and no other. */
export function practiceByTrade(logs: readonly TradeLog[], trades: readonly PretendTrade[]): Map<string, PretendTrade> {
  const shown = new Map<string, PretendTrade>();
  const done = new Set<string>();
  const buys = logs
    .flatMap((log) => {
      // Only a day the reader gave: a day filled in when the trade was logged cannot say which came first.
      const saved = log.status === 'applied' && log.side === 'buy' ? savedDay(log) : null;
      return saved?.kind === 'given' ? [{ log, day: saved.day }] : [];
    })
    .sort((a, b) => a.day.localeCompare(b.day));
  for (const { log, day } of buys) {
    if (done.has(log.symbol)) continue;
    const before = practisedBefore(trades, log.symbol, day);
    if (!before) continue;
    done.add(log.symbol);
    shown.set(log.id, before);
  }
  return shown;
}

/** Asked for only once an account's own log is on the screen. */
export function usePractice(logs: TradeLog[] | null, wanted: boolean): { byTrade: Map<string, PretendTrade>; finished: number } {
  const { read } = usePretendTrades(wanted);
  const { notes } = useTradeNotes(wanted);
  const trades = read.state === 'ready' ? read.trades : [];
  return {
    byTrade: practiceByTrade(logs ?? [], trades),
    finished: notes.state === 'ready' ? practiceReview(trades, notes).finished.length : 0,
  };
}

export function PractisedFirst({ trade, now = new Date() }: { trade: PretendTrade; now?: Date }) {
  const so = practiceSoFar(trade);
  const own = so ? moveWords(so.move.pct) : null;
  const fund = trade.indexSymbol ? indexNames([trade]).replace(/^the /, '') : 'index fund';
  const tone = own?.tone === 'up' ? 'text-positive' : own?.tone === 'down' ? 'text-negative-soft' : 'text-ink-2';
  return (
    <div data-practised className="mb-[12px] space-y-[8px] rounded-control bg-panel p-[12px]">
      <Tag>Pretend money</Tag>
      <div>
        <p data-name-row={own ? 'first' : undefined} className="flex items-baseline justify-between gap-[12px]">
          <b className="min-w-0 break-words text-body font-semibold text-ink">You practised {trade.symbol} first</b>
          {own ? <span className={`shrink-0 font-mono text-body font-semibold tabular-nums ${tone}`}>{own.text}</span> : null}
        </p>
        <p className="text-xs text-ink-3">
          {so ? `${dayOf(trade.boughtOn, now)} to ${dayOf(so.on, now)} · ${so.move.indexPct === null ? 'no fund price' : `${fund} ${moveWords(so.move.indexPct).text}`}` : `Bought ${dayOf(trade.boughtOn, now)} · ${trade.sold ? 'no price at the sale' : 'no result yet'}`}
        </p>
      </div>
      <Action block quiet href={didItPayHref(trade.id)}>See how the practice went</Action>
    </div>
  );
}

export function PracticeReviewRow({ finished }: { finished: number }) {
  return finished > 0 ? (
    <ListCard label="Practice review">
      <PlainRow tall name="Practice review" second={`${finishedWords(finished)}, pretend money`} chevron href={REVIEW_PAGE} />
    </ListCard>
  ) : null;
}
