'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Plus, RotateCw } from 'lucide-react';
import { Action, EmptyState, ICON, ListCard, Notice, TextAction } from '@/components/ScreenKit';
import { lineRangeWords, oneScale } from '@/components/ScreenKitCharts';
import { ChoiceList, PageHeader, Sheet, type Choice } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { LoggedWords, LogTradeForm, type LoggedTrade, type TradeDraft } from '@/components/trades/LogTradeForm';
import { PracticeReviewRow, PractisedFirst, usePractice } from '@/components/trades/PractisedFirst';
import { TradeLine, TradeRow, type TradeLog } from '@/components/trades/TradeRow';
import { TradesCard, TradesWaiting } from '@/components/trades/TradesCard';
import { sinceTrade, tradeDayOf } from '@/components/trades/trade-lines';
import { cashAmount } from '@/components/trades/useTradeLogs';
import { formatShares } from '@/lib/format';
import { takeHandOver } from '@/lib/hand-over';
import { localDayIso, withWeekday } from '@/lib/local-day';
import {
  loadLocalTradeLogs,
  undoLocalTradeLog,
  undoReach,
  undoRefusal,
  LOCAL_TRADE_ID_PREFIX,
  TRADES_CHANGED_EVENT,
} from '@/lib/local-trades';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { holdingsKey } from '@/lib/request-holding-actions';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { SOLO_TRADE_SENT } from '@/lib/solo-trade-words';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import type { DashboardData } from '@/types/scanner';

/**
 * What the undo sheet says will happen, before anything changes. A holding still exactly as the trade
 * left it goes back whole. Once the reader has changed it, only the trade's own shares move, and the
 * sheet says so. An account's book (or a log Lyra cannot read back) is not checked here, so the sheet
 * says both cases.
 */
export function undoLines(log: { id: string; symbol: string; side: string; quantity_delta: number }): string[] {
  const local = log.id.startsWith(LOCAL_TRADE_ID_PREFIX) ? loadLocalTradeLogs().find(({ id }) => id === log.id) : undefined;
  // An undo this device would refuse says why here, before the reader confirms.
  const refused = local ? undoRefusal(local) : null;
  if (refused) return refused;
  const reach = local ? undoReach(local) : 'unknown';
  const shares = formatShares(Math.abs(log.quantity_delta));
  const moves = log.side === 'buy' ? `only its ${shares} shares come off` : `only its ${shares} shares go back on`;
  const kept = 'The trade stays in the log, marked Undone.';
  if (reach === 'whole') return ['Your holding and any saved cash balance go back to what they were.', kept];
  if (reach === 'shares') return [`You changed ${log.symbol} since this trade, so ${moves}.`, 'Any saved cash it moved goes back.', kept];
  return [`If you changed ${log.symbol} since this trade, ${moves}.`, 'Otherwise your holding goes back to what it was.', 'Any saved cash it moved goes back.', kept];
}

/**
 * The same for the trade log's own sheet, as trades-log-v3.html draws it: where the device knows the holding goes back
 * whole, it says the shares and the cash that move. Every other case keeps the words above.
 */
function undoMoves(log: TradeLog): string[] {
  const local = log.id.startsWith(LOCAL_TRADE_ID_PREFIX) ? loadLocalTradeLogs().find(({ id }) => id === log.id) : undefined;
  if (!local || local.cash_moved === undefined || undoRefusal(local) || undoReach(local) !== 'whole') return undoLines(log);
  const buying = log.side === 'buy';
  const shares = `Your ${formatShares(Math.abs(log.quantity_delta))} ${log.symbol} shares ${buying ? 'come off' : 'go back on'} Portfolio`;
  if (!local.cash_moved) return [`${shares}.`, 'Your saved cash stays as it is.'];
  const cash = cashAmount(Math.abs(local.cash_moved), local.cash_currency ?? '');
  return [`${shares} and ${cash} ${buying ? 'goes back to' : 'comes off your'} cash.`];
}

/** The account's log as it is saved now, or null when it could not be read. */
async function readAccountLog(): Promise<TradeLog[] | null> {
  try {
    const response = await fetch('/api/trades');
    const data = (await response.json()) as { ok?: boolean; logs?: TradeLog[] };
    return response.ok && data.ok ? (data.logs ?? []) : null;
  } catch {
    return null;
  }
}

/** Undo on the account. Null is an answer that never came, or one that cannot say: the trade may have been undone all the same. */
async function undoOnAccount(id: string): Promise<{ ok: true; note?: string } | { ok: false; error: string } | null> {
  try {
    const response = await fetch('/api/trades', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = (await response.json()) as { ok?: boolean; error?: string; unsure?: boolean; data?: { note?: unknown } };
    if (data.unsure || response.status >= 500) return null;
    if (!response.ok || !data.ok) return { ok: false, error: data.error || 'Undo failed.' };
    // Migration 115: undo says when it kept a lot the reader changed since, or did not bring back a removed one.
    return { ok: true, note: typeof data.data?.note === 'string' ? data.data.note : undefined };
  } catch {
    return null;
  }
}

type Order = 'newest' | 'oldest' | 'ticker';
const ORDERS: Choice<Order>[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'ticker', label: 'Ticker' },
];
const LIST_NAME: Record<Order, string> = { newest: 'Trade log, newest first', oldest: 'Trade log, oldest first', ticker: 'Trade log, by ticker' };

/** A trade that can have a line of its own: a buy still in the log, with a day to count from. What a share did after it was sold is not shown. */
const canHaveLine = (log: TradeLog): boolean => log.status === 'applied' && log.side === 'buy' && tradeDayOf(log) !== null;

/** Daily closes for the bought shares, read after the rows are on screen. Null while they are read, or when they could not be. */
function useCloses(logs: TradeLog[] | null): ClosesBySymbol | null {
  const wanted = useMemo(() => holdingsKey((logs ?? []).filter(canHaveLine)), [logs]);
  const [read, setRead] = useState<{ wanted: string; closes: ClosesBySymbol | null } | null>(null);
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    void requestHoldingCloses(wanted, '5y').then((closes) => {
      if (live) setRead({ wanted, closes });
    });
    return () => {
      live = false;
    };
  }, [wanted]);
  return read?.wanted === wanted ? read.closes : null;
}

/**
 * The Trade log, as trades-log-v3.html draws it: the reader's trades marked on their own portfolio's line, then each
 * trade with what the share has done since. An opened trade holds the reader's reason and the way to undo it.
 *
 * It is also the lasting way back from a trade logged in chat, whose own undo goes when the chat is closed: this reads
 * user_trade_logs (RLS-scoped) or this device's log, newest first, and undoes through DELETE /api/trades (newest first
 * for each ticker). `data` is the page's read, which the line comes from; without it the page has its figure and rows.
 */
export function TradeLogView({ solo = false, names = {}, data }: { solo?: boolean; names?: Record<string, string>; data?: DashboardData }) {
  const [logging, setLogging] = useState(false);
  // The stock whose page sent the reader here (hand-over.ts). Kept only while the form it opened is up.
  const [startWith, setStartWith] = useState('');
  const [saving, setSaving] = useState(false);
  const [logged, setLogged] = useState<LoggedTrade | null>(null);
  /** What was typed in a trade that was refused, kept to try again with once the form is closed. */
  const [failed, setFailed] = useState<TradeDraft | null>(null);
  const [journalId, setJournalId] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [order, setOrder] = useState<Order>('newest');
  const [sorting, setSorting] = useState(false);
  const [logs, setLogs] = useState<TradeLog[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  // The last read of the list did not come back, so a trade just saved cannot be looked for in it.
  const [unread, setUnread] = useState(false);
  const [demo, setDemo] = useState(false);
  const [reversed, setReversed] = useState<(Pick<TradeLog, 'id' | 'symbol'> & { note?: string }) | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const closes = useCloses(logs);
  // Practice is kept on an account only, so a log on this device, or none that could be read, asks for none.
  const practice = usePractice(logs, !solo && !demo && !unread && Boolean(logs?.length) && isSupabaseConfigured());

  const load = useCallback(async () => {
    setError(null);
    if (solo) {
      setDemo(true);
      setLogs(loadLocalTradeLogs());
      return;
    }
    try {
      const res = await fetch('/api/trades');
      const data = await res.json();
      if (data.demo) {
        // Solo/demo deployment - the log lives in this browser (local-trades.ts), so read
        // it back instead of rendering a dead-end banner over an empty table.
        setDemo(true);
        setLogs(loadLocalTradeLogs());
        return;
      }
      if (res.status === 401) {
        // Audit V4-043: signed out is not an error - say what the page holds and how to get in.
        setSignedOut(true);
        setUnread(true);
        setLogs([]);
        return;
      }
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not load your trade log.');
        setUnread(true);
        setLogs([]);
        return;
      }
      setUnread(false);
      setLogs((data.logs as TradeLog[]) ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your trade log.');
      setUnread(true);
      setLogs([]);
    }
  }, [solo]);

  useEffect(() => {
    load();
    // Chat logs trades into the same local store - re-read when it changes.
    window.addEventListener(TRADES_CHANGED_EVENT, load);
    return () => window.removeEventListener(TRADES_CHANGED_EVENT, load);
  }, [load]);

  // "Log a trade" on a stock's page leads here: open the form with that stock in it, once.
  useEffect(() => {
    const symbol = takeHandOver('trade');
    if (!symbol) return;
    setStartWith(symbol);
    setLogging(true);
  }, []);

  // A ref, not busyId: a second tap before the re-render would still read busyId as empty, and its
  // "Already undone." would replace the first undo's message.
  const undoing = useRef(false);
  const undo = useCallback(
    async ({ id, symbol }: TradeLog) => {
      if (undoing.current) return;
      undoing.current = true;
      setBusyId(id);
      setReversed(null);
      setError(null);
      try {
        // Local rows undo locally - there is no server row to soft-delete.
        if (id.startsWith(LOCAL_TRADE_ID_PREFIX)) {
          const result = undoLocalTradeLog(id);
          if (result.ok) setReversed({ id, symbol, note: result.note });
          else setError(result.error || 'Undo failed.');
          setLogs(loadLocalTradeLogs());
          return;
        }
        const answer = await undoOnAccount(id);
        if (answer?.ok) {
          await load();
          setReversed({ id, symbol, note: answer.note });
          return;
        }
        if (answer) {
          setError(answer.error);
          return;
        }
        // No answer, so the saved row says what happened. A log that cannot be read leaves the list as it is.
        const fresh = await readAccountLog();
        if (fresh) setLogs(fresh);
        const status = fresh?.find((log) => log.id === id)?.status;
        if (status === 'undone') setReversed({ id, symbol, note: 'Check your shares and cash in Portfolio.' });
        else if (status === 'applied') setError(`Lyra read your log again and the ${symbol} trade is not undone, so you can try again.`);
        else setError(`Lyra could not confirm the ${symbol} trade was undone, so check your trade log before you try again.`);
      } finally {
        undoing.current = false;
        setBusyId(null);
      }
    },
    [load],
  );

  const since = useMemo(() => {
    const today = localDayIso(new Date());
    return new Map((logs ?? []).filter(canHaveLine).map((log) => [log.id, sinceTrade(tradeDayOf(log), closes?.[log.symbol] ?? null, today)]));
  }, [closes, logs]);
  const range = useMemo(() => oneScale([...since.values()].map((line) => line?.points)), [since]);
  const drawn = [...since.values()].some(Boolean);
  // The latest close each line runs to. New York and Sydney can close on different days, so both ends are named then.
  const ends = [...new Set([...since.values()].flatMap((line) => (line ? [line.to] : [])))].sort();
  const endWords = ends.length > 1 ? `ending ${withWeekday(ends[0]!)} to ${withWeekday(ends.at(-1)!)}` : ends.length > 0 ? `to ${withWeekday(ends[0]!)}` : '';

  const ordered = useMemo(() => {
    const list = [...(logs ?? [])];
    if (order === 'oldest') return list.reverse();
    return order === 'ticker' ? list.sort((a, b) => a.symbol.localeCompare(b.symbol)) : list;
  }, [logs, order]);

  // A saved trade is said while the list holds it, and when the list cannot be read: silence there invites a second entry.
  const listed = !!logs?.some(({ id, status }) => id === logged?.id && status === 'applied');
  const saved = logged && logged.id !== reversed?.id && (listed || unread)
    ? <p role="status" className="text-sub text-positive"><LoggedWords trade={logged} listed={listed} /></p>
    : null;

  if (signedOut) {
    return (
      <div className="space-y-3">
        <PageHeader title="Trade log" backHref="/portfolio" />
        <section className="terminal-panel space-y-3 rounded-panel p-4 text-sub text-ink-2">
          {saved}
          <p>Sign in to see your trade log. Your recorded trades appear here, newest first, with an undo.</p>
          <Action href="/auth/login">Sign in</Action>
        </section>
      </div>
    );
  }

  const pending = logs?.find(({ id, status }) => id === undoId && status === 'applied');
  const empty = logs?.length === 0;
  /** A refused trade with its form closed: the notice stands in place of the chart, over the rows. */
  const notSaved = failed !== null && !logging;
  // Quiet while a sheet is open: the sheet's own button is then the one gradient on the screen.
  const add = (
    <Action quiet={logging || !!pending} onClick={() => setLogging(true)}>
      <Plus aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
      Log a trade
    </Action>
  );
  const closeForm = () => {
    setLogging(false);
    setStartWith('');
  };
  const list = (
    <ListCard label={LIST_NAME[order]}>
      {ordered.map((log) => (
        <TradeRow
          key={log.id}
          log={log}
          company={names[log.symbol]}
          open={log.status === 'applied' && journalId === log.id}
          onToggle={() => setJournalId(journalId === log.id ? null : log.id)}
          since={since.get(log.id) ?? null}
          room={since.has(log.id)}
          range={range}
          undo={<TextAction label={busyId === log.id ? 'Undoing...' : 'Undo trade'} disabled={busyId !== null} onClick={() => setUndoId(log.id)} />}
          practised={practice.byTrade.has(log.id) ? <PractisedFirst trade={practice.byTrade.get(log.id)!} /> : null}
        />
      ))}
    </ListCard>
  );
  const foot = (
    <details data-solo-more={demo || undefined} className="text-xs leading-relaxed text-ink-3">
      <summary className="min-h-11 cursor-pointer list-none py-3 [&::-webkit-details-marker]:hidden">
        {drawn && !notSaved ? `Lines run from the trade to the latest close${range ? `, ${lineRangeWords(range)}` : ''}. ` : ''}
        {drawn && !notSaved ? `Daily closes: Yahoo Finance, ${endWords}. ` : ''}
        {demo ? 'Saved on this device. ' : ''}A record only, not a broker. <span className="text-blue-info underline underline-offset-2">How it works</span>
      </summary>
      <div className="space-y-2">
        {demo && <p>Your trade log stays on this device. What you type in chat goes to Lyra&apos;s server.</p>}
        {demo && <p>{SOLO_TRADE_SENT}</p>}
        <p>Tap a trade to record your reason, to undo it, and to see when you logged it.</p>
        <p>Each trade shows the day you gave.<br />With none, it says so, and the days are counted from when you logged it.</p>
        <p>Since is the change in the share&apos;s price from the close on the day you bought to the latest close.<br />It is not your return.<br />Daily closes come from Yahoo Finance.</p>
        <p>Once 30 and 90 days have passed, your reason shows how far the price moved since that day&apos;s close.</p>
        {!demo && <p>What you log comes off the cash saved in your account.<br />To record a sale, <Link href="/holdings" prefetch={false} className="text-blue-info underline underline-offset-2">change the holding</Link>.</p>}
        <p>Undo restores your position and any saved cash balance.<br />Undo the newest trade for a ticker first.</p>
      </div>
    </details>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <PageHeader title="Trade log" backHref="/portfolio" />
        {/* Not while the log is read: an empty log puts this button in its card, and a press as it moved would be lost. */}
        {!logs || empty || notSaved ? null : (
          <span className="flex items-center gap-[8px]">
            <span className="max-lg:hidden"><Action quiet onClick={() => setSorting(true)}>{`Sort: ${order}`}</Action></span>
            {add}
          </span>
        )}
      </div>
      {error && <p role="alert" className="rounded-panel bg-negative-tint p-3 text-sub text-negative-soft">{error}</p>}
      {saved}
      {reversed && (
        <p key={reversed.id} role="status" className="text-sub text-positive">
          <span className="block">Trade undone for {reversed.symbol}.</span>
          {/* A note says what the undo really did (only the trade's shares, a lot kept): no "restored" above it. */}
          {reversed.note ? (
            <span className="block">{reversed.note}</span>
          ) : (
            <span className="block">Your holdings and any saved cash balance have been restored.</span>
          )}
        </p>
      )}
      {notSaved ? (
        <>
          <Notice kind="trouble" headline="That trade did not save" lines={['Nothing changed.', 'Your figures are still in the form.']} />
          <Action quiet wide onClick={() => setLogging(true)}>
            <RotateCw aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
            Try again
          </Action>
        </>
      ) : null}
      {!logs ? <TradesWaiting /> : empty ? (
        <>
          {error ? add : (
            <section className="terminal-panel rounded-panel">
              <EmptyState
                icon={BookOpen}
                line="No trades logged yet."
                second={demo ? 'Log a buy or a sell to keep your record.' : 'Log a buy here or with Lyra in chat, and it appears here.'}
                action={notSaved ? null : add}
              />
            </section>
          )}
          {foot}
        </>
      ) : notSaved ? <>{list}{foot}</> : (
        // On a phone: the line, the trades, the small print. On a laptop the small print sits under the line, beside the trades.
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_1fr] lg:gap-x-4">
          <div className="min-w-0"><TradesCard trades={logs} data={data} /></div>
          <div className="min-w-0 space-y-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">{list}<PracticeReviewRow finished={practice.finished} /></div>
          <div className="min-w-0 lg:col-start-1 lg:row-start-2">{foot}</div>
        </div>
      )}

      <Sheet open={sorting} title="Sort" onClose={() => setSorting(false)}>
        <ChoiceList<Order> label="Sort" mark="check" choices={ORDERS} value={order} onChange={(value) => { setOrder(value); setSorting(false); }} />
      </Sheet>
      <Sheet open={logging} title="Log a trade" onClose={() => { if (!saving) closeForm(); }}>
        <LogTradeForm
          account={!demo}
          symbol={startWith}
          draft={failed}
          names={names}
          onBusy={setSaving}
          onFailed={setFailed}
          onLogged={(result) => {
            if (demo) setLogs(loadLocalTradeLogs());
            else void load();
            setLogged(result);
            setReversed(null);
            if (!result.stay) closeForm();
          }}
          onDone={closeForm}
          onOpenLog={() => { closeForm(); void load(); }}
        />
      </Sheet>
      {pending && (
        <Sheet open title="Undo this trade?" onClose={() => setUndoId(null)}>
          <TradeLine log={pending} company={names[pending.symbol]} />
          <p className="mt-[8px] text-xs text-ink-3"><Sentences plain headline={undoMoves(pending)[0]!} lines={undoMoves(pending).slice(1)} /></p>
          <div className="mt-4 grid grid-cols-2 gap-[8px]">
            <Action quiet wide onClick={() => setUndoId(null)}>Keep it</Action>
            <Action wide onClick={() => { setUndoId(null); void undo(pending); }}>Undo</Action>
          </div>
        </Sheet>
      )}
    </div>
  );
}
