'use client';

import type { ReactNode } from 'react';
import { LogoTile } from '@/components/LogoTile';
import { Spark, type LineRange } from '@/components/ScreenKitCharts';
import { TradeJournal } from '@/components/trades/TradeJournal';
import { loggedDay, savedDay, savedDayWords } from '@/components/trades/trade-day';
import type { SinceTrade } from '@/components/trades/trade-lines';
import { cashAmount, tradePrice } from '@/components/trades/useTradeLogs';
import { clockTime, formatSessionDay, formatSharePrice, formatShares, formatSignedPercent } from '@/lib/format';
import { dayLabel, writtenDay } from '@/lib/local-day';
import { rateWords } from '@/lib/local-trades';
import { tradeCurrency } from '@/lib/symbols';

export interface TradeLog {
  id: string;
  symbol: string;
  side: string;
  notional_value: number;
  quantity_delta: number;
  fill_price: number;
  cash_delta: number;
  status: 'applied' | 'undone';
  source: string | null;
  created_at: string;
  undone_at: string | null;
  /** The day saved with the trade (YYYY-MM-DD). `savedDay` says whether the reader gave it. */
  traded_on?: string | null;
  /** A brokerage fee the reader typed; already inside cash_delta. */
  fee?: number;
  /** What the trade was priced in. An account's comes from /api/trades, 'unknown' where the saved one may have been filled in. */
  currency?: string | null;
  /** Device trades: what the trade moved the saved cash by, in the cash's currency, and the rate used. Null = left alone. */
  cash_moved?: number | null;
  cash_currency?: string;
  fx_rate?: number;
  fx_session?: string;
  /** Who published the rate, saved with the trade. Absent on trades logged before it was kept. */
  fx_source?: string;
  /** Device trades: why the saved cash was left alone, as a phrase. */
  cash_why?: string;
}

/** What happened to the saved cash: the converted amount and its rate, or that the cash was left alone. */
function cashLine(log: TradeLog, currency: string): string | null {
  if (log.cash_moved === null) return log.cash_why ? `Your saved cash was not changed, since ${log.cash_why}` : 'Your saved cash was not changed';
  // No "per unknown": a rate line needs a real currency code on both sides.
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  if (typeof log.cash_moved !== 'number' || !log.cash_currency || log.cash_currency === currency || !log.fx_rate) return null;
  // The source saved with the trade. A trade logged before it was kept has none: every rate then was read from
  // Yahoo Finance (src/lib/fx.ts), so those say so.
  const from = [log.fx_source || 'Yahoo Finance', formatSessionDay(log.fx_session)].filter(Boolean).join(', ');
  return `${formatSharePrice(Math.abs(log.cash_moved), log.cash_currency)} of your cash, at ${rateWords(log.fx_rate)} ${log.cash_currency} per ${currency} (${from})`;
}

const known = (code: string): boolean => /^[A-Z]{3}$/.test(code);

/** "Tue 8 Dec", and an older year written out: "8 Dec 2025". */
const dayOut = (day: string): string => (day.slice(0, 4) === String(new Date().getFullYear()) ? dayLabel(day) : writtenDay(day));

/** The day the reader gave, or that none was given. */
const tradeDay = (log: TradeLog): string => savedDayWords(log, dayOut);

/** The same, with when it was logged where the reader gave no day. */
function tradeDate(log: TradeLog): string {
  const saved = savedDay(log);
  if (saved.kind === 'given') return tradeDay(log);
  const time = new Date(log.created_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return saved.kind === 'none' ? `day not given, logged ${dayOut(loggedDay(log))} ${time}` : `${tradeDay(log)} ${time}`;
}

/** "Bought 20 at US$131.80, 8 Mar 2024". A price never breaks across lines. */
function TradeWords({ log }: { log: TradeLog }) {
  // A trade with no saved currency takes its listing's (.AX is AUD, a plain US symbol USD); any other name is 'unknown' and its amounts show as plain numbers.
  const currency = tradeCurrency(log.symbol, log.currency);
  return (
    <span data-trade-words className="block break-words text-xs text-ink-3">
      {log.side === 'buy' ? 'Bought' : 'Sold'} {formatShares(Math.abs(log.quantity_delta))} at <span className={known(currency) ? 'whitespace-nowrap' : undefined}>{tradePrice(log)}</span>, {tradeDay(log)}
    </span>
  );
}

/** A trade by itself, for the sheet that asks about it: the company's mark, its ticker and what was traded. */
export function TradeLine({ log, company }: { log: TradeLog; company?: string }) {
  return (
    <div className="flex min-h-[52px] items-center gap-[12px]">
      <LogoTile symbol={log.symbol} name={company} />
      <span className="min-w-0 flex-1">
        <b className="block text-body font-semibold text-ink">{log.symbol}</b>
        <TradeWords log={log} />
      </span>
    </div>
  );
}

/** What the share has done since, green or red by the figure as printed: a move that reads 0.0% is neither. */
function Since({ changePct }: { changePct: number }) {
  const printed = Math.round(changePct * 10);
  const look = printed > 0 ? 'text-positive' : printed < 0 ? 'text-negative-soft' : 'text-ink-2';
  return <span data-since className={`block whitespace-nowrap text-xs font-semibold tabular-nums ${look}`}>Since {formatSignedPercent(changePct)}</span>;
}

/**
 * One trade in the log, as trades-log-v3.html draws it: what was traded and when, a small line from the trade to the
 * latest close, and the cash with what the share has done since. Tapping it opens the reader's reason with Undo beside
 * it. An undone trade keeps its cash, says Undone, and does not open.
 */
export function TradeRow({ log, company, open, onToggle, since, room, range, undo, practised = null }: {
  log: TradeLog;
  company?: string;
  open: boolean;
  onToggle: () => void;
  since: SinceTrade | null;
  /** A line may come for this trade: its room is kept from the start, so nothing moves when it does. */
  room: boolean;
  /** The one scale every line in the list is drawn to. */
  range: LineRange | null;
  /** The way to undo it, beside the reason's own buttons. */
  undo: ReactNode;
  /** The practice trade that came before this one, under the row (PractisedFirst.tsx). */
  practised?: ReactNode;
}) {
  const applied = log.status === 'applied';
  const currency = tradeCurrency(log.symbol, log.currency);
  const cash = cashLine(log, currency);
  const words = (
    <>
      <span className="block text-body font-semibold text-ink">{log.symbol}</span>
      <TradeWords log={log} />
    </>
  );
  return (
    <li data-trade={log.id} className="border-b border-line last:border-b-0">
      {/* A long amount takes a line of its own, at the right, where the row has no room beside the words for it. */}
      <div data-fact-row className="relative flex min-h-[64px] flex-wrap items-center gap-x-[12px] gap-y-[2px] py-[10px]">
        <LogoTile symbol={log.symbol} name={company} />
        {/* The press area is the whole row, not the words: static and transform-none undo the 44px area a touch screen
            gives every button (globals.css). The words' own box fills the row inside its padding, 44px, even on one line. */}
        {applied ? (
          <button
            type="button"
            data-row-words
            aria-expanded={open}
            aria-label={`${log.side.toUpperCase()} ${log.symbol} ${formatShares(Math.abs(log.quantity_delta))} shares at ${tradePrice(log)}, ${tradeDate(log)}, reason`}
            onClick={onToggle}
            className="static min-h-[44px] min-w-0 flex-[1_1_96px] text-left after:absolute after:inset-0 after:transform-none"
          >
            {words}
          </button>
        ) : <div data-row-words className="min-w-0 flex-[1_1_96px]">{words}</div>}
        {room ? (
          <span data-line-room className="flex h-[24px] w-[44px] shrink-0 max-[359px]:hidden">
            {since ? <Spark values={since.points} range={range} /> : null}
          </span>
        ) : null}
        <span data-row-figure className="ml-auto text-right">
          <span data-cash className={`block text-body font-semibold tabular-nums text-ink ${known(currency) ? 'whitespace-nowrap' : 'max-w-[45vw]'}`}>
            {Number.isFinite(log.cash_delta) ? (
              <>{log.cash_delta < 0 ? '-' : log.cash_delta > 0 ? '+' : ''}<span>{cashAmount(Math.abs(log.cash_delta), currency)}</span></>
            ) : 'Unavailable'}
          </span>
          {applied ? (since ? <Since changePct={since.changePct} /> : null) : <span className="block text-xs text-ink-3">Undone</span>}
        </span>
      </div>
      {open ? (
        <div className="grid gap-[8px] pb-[12px]">
          <TradeJournal trades={[log]} undo={undo} />
          <div className="text-xs text-ink-3">
            {company ? <p>{company}</p> : null}
            {cash ? <p>{cash}</p> : null}
            <p>Logged {clockTime(log.created_at)}.</p>
          </div>
        </div>
      ) : null}
      {practised}
    </li>
  );
}
