'use client';

import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { Action } from '@/components/ScreenKit';
import { fieldLabelClass } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import {
  OUTCOME_DAYS,
  REASON_MAX,
  cleanReason,
  daysAfterTrade,
  loadDeviceReasons,
  outcomeAfter,
  readingStillApplies,
  saveDeviceReason,
  type PriceSeries,
  type TradeReason,
} from '@/lib/trade-journal';
import { savedDay } from '@/components/trades/trade-day';
import { plannedReason, savePlannedReason } from '@/lib/trade-check';
import { LOCAL_TRADE_ID_PREFIX } from '@/lib/local-trades';
import { formatSignedPercent } from '@/lib/format';
import { postSymbol } from '@/lib/request-signal';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';

interface Trade {
  id: string;
  symbol: string;
  side?: string;
  created_at: string;
  /** The day saved with the trade (YYYY-MM-DD). The journal counts from it when the reader gave it. */
  traded_on?: string | null;
}

interface ReasonsResponse {
  ok: boolean;
  account?: boolean;
  owner?: string | null;
  reasons?: TradeReason[];
  saved?: TradeReason;
  error?: string;
}

/** When the trade counts from: the day the reader said, else the moment it was logged. */
function tradeAt(trade: Trade): string {
  const saved = savedDay(trade);
  return saved.kind === 'given' ? `${saved.day}T00:00:00Z` : trade.created_at;
}

async function readingNow(symbol: string): Promise<{ score: number | null; status: string | null }> {
  try {
    const data = (await (await postSymbol('/api/signals', symbol)).json()) as {
      ok?: boolean;
      signal?: { score?: number; status?: string };
    };
    if (data.ok && data.signal) return { score: data.signal.score ?? null, status: data.signal.status ?? null };
  } catch {
    /* no reading - the reason is still saved */
  }
  return { score: null, status: null };
}

/** The kit's box, tall enough for two lines: a reason is often a sentence. */
const REASON_BOX =
  'mt-[4px] block w-full min-w-0 resize-none rounded-control border border-line-strong bg-panel px-[12px] py-[10px] text-body text-ink outline-none transition placeholder:text-body focus:border-blue focus:ring-4 focus:ring-blue-tint';

/**
 * The reason in its own box, saved or not, with Save, Remove reason and the way to undo the trade on one line
 * (trades-log-v3.html). Saving other words over a saved reason writes it again: today is then the day it was written.
 */
function Entry({ trade, saved, onSave, onRemove, undo }: { trade: Trade; saved?: TradeReason; onSave: (text: string) => Promise<boolean>; onRemove: () => Promise<boolean>; undo?: ReactNode }) {
  const [text, setText] = useState(saved?.reason ?? '');
  /** Save was pressed and the words in the box are the ones kept. */
  const [kept, setKept] = useState(false);
  // The reason written in "Check a trade first", offered on a trade logged in the last day, to keep or change. Read
  // after mount: it is on this device. An older trade in the same name had its own reason, so it is not offered there.
  useEffect(() => {
    if (readingStillApplies(trade.created_at)) setText((now) => now || plannedReason(trade.symbol));
  }, [trade.symbol, trade.created_at]);
  const whyId = useId();
  const [busy, setBusy] = useState(false);
  const [series, setSeries] = useState<PriceSeries | null | undefined>(undefined);
  const due = !!saved && OUTCOME_DAYS.some((days) => outcomeAfter(null, tradeAt(trade), days).state !== 'not-yet');

  useEffect(() => {
    if (!due) return;
    let alive = true;
    postSymbol('/api/trades/prices', trade.symbol)
      .then((res) => res.json())
      .then((data: { series?: PriceSeries | null }) => alive && setSeries(data.series ?? null))
      .catch(() => alive && setSeries(null));
    return () => {
      alive = false;
    };
  }, [due, trade.symbol]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const reason = cleanReason(text);
  const save = () => {
    // Pressed on the words already kept: nothing to write again, and the day it was written stays.
    if (reason === saved?.reason) return setKept(true);
    return void run(async () => {
      if (!(await onSave(reason))) return;
      savePlannedReason(trade.symbol, '');
      setText(reason);
      setKept(true);
    });
  };
  const remove = () => void run(async () => {
    if (!(await onRemove())) return;
    setText('');
    setKept(false);
  });

  const outcomes = OUTCOME_DAYS.map((days) => outcomeAfter(series ?? null, tradeAt(trade), days));
  // With no day given the days are counted from when it was logged, and the line says so.
  const given = savedDay(trade).kind === 'given';
  const late = saved ? daysAfterTrade(tradeAt(trade), saved.createdAt) : 0;
  return (
    <li className="grid gap-[8px]">
      <div>
        <p className={fieldLabelClass}>Why did you {trade.side === 'sell' ? 'sell' : 'buy'} it?</p>
        <textarea
          aria-label={`Your reason for the ${trade.symbol} trade`}
          className={REASON_BOX}
          maxLength={REASON_MAX}
          onChange={(event) => { setText(event.target.value); setKept(false); }}
          placeholder="Add your reason"
          rows={2}
          value={text}
        />
      </div>
      {!saved ? null : reason && reason !== saved.reason ? (
        <p className="text-xs leading-4 text-ink-3">
          <span className="block">Saving this makes today the day you wrote it.</span>
          {saved.engineScore !== null ? <span className="block">Lyra&apos;s earlier reading is not kept.</span> : null}
        </p>
      ) : (
        <p className="text-xs leading-4 text-ink-3">
          {late > 0 ? `Written ${late} day${late === 1 ? '' : 's'} after ${given ? 'the trade' : 'you logged it'}. ` : ''}
          {due && !given ? 'Days are counted from when you logged it. ' : ''}
          {saved.engineScore !== null
            ? `Lyra's reading when you wrote it: score ${Math.round(saved.engineScore)}, ${(saved.engineStatus ?? 'no status').replaceAll('_', ' ')}.`
            : "Lyra's reading was not recorded."}
        </p>
      )}
      {saved && due && <p className="text-xs leading-4 text-ink-2">
        {outcomes.map((outcome) => {
          const value =
            outcome.state === 'measured'
              ? formatSignedPercent(outcome.changePct, 1)
              : outcome.state === 'not-yet'
                ? 'not there yet'
                : series === undefined
                  ? 'loading'
                  : 'no price';
          return `${outcome.days} days on: ${value}.`;
        }).join(' ')}
      </p>}
      {saved && outcomes.some((outcome) => outcome.state === 'measured') && <p className="text-xs leading-4 text-ink-3">From Yahoo Finance daily closes</p>}
      {!reason && <p id={whyId} className="text-xs text-ink-3">Write a reason to save it.</p>}
      {kept && <p role="status" className="text-xs text-ink-3">Your reason is saved.</p>}
      <div className="flex flex-wrap items-center gap-[8px]">
        <Action quiet disabled={busy} waits={reason ? undefined : whyId} onClick={save}>Save</Action>
        {saved ? <Action quiet disabled={busy} onClick={remove}>Remove reason</Action> : null}
        {undo}
      </div>
    </li>
  );
}

/**
 * Your reason for each trade, shown back with what the price did 30 and 90 days later. `undo` is the way to take the
 * trade back: it sits with the reason's own buttons, and stands alone while the reasons are read or cannot be.
 */
export function TradeJournal({ trades, undo }: { trades: Trade[]; undo?: ReactNode }) {
  const [account, setAccount] = useState(false);
  const [owner, setOwner] = useState<string | null>(null);
  const [reasons, setReasons] = useState<TradeReason[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = (await (await fetch('/api/trades/reasons')).json()) as ReasonsResponse;
      if (!data.ok) throw new Error(data.error);
      const who = data.owner ?? null;
      setOwner(who);
      setAccount(!!data.account);
      setReasons([...(data.reasons ?? []), ...loadDeviceReasons(who).filter((d) => !data.reasons?.some((r) => r.tradeLogId === d.tradeLogId))]);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not load your saved reasons.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onDeviceOnly = (id: string) => !account || id.startsWith(LOCAL_TRADE_ID_PREFIX);

  /** False when it was refused, and the words why are on the page. */
  const refuse = (words: string): false => {
    setError(words);
    return false;
  };
  const keep = (entry: TradeReason): true => {
    setReasons((list) => [...(list ?? []).filter((r) => r.tradeLogId !== entry.tradeLogId), entry]);
    return true;
  };

  const save = async (trade: Trade, text: string): Promise<boolean> => {
    setError(null);
    if (!onDeviceOnly(trade.id)) {
      const res = await fetch('/api/trades/reasons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeLogId: trade.id, reason: text }),
      });
      const data = (await res.json()) as ReasonsResponse;
      if (!data.ok) return refuse(data.error ?? 'Could not save your reason. Try again.');
      if (data.saved) return keep(data.saved);
    }
    const reading = readingStillApplies(tradeAt(trade)) ? await readingNow(trade.symbol) : { score: null, status: null };
    const entry = { tradeLogId: trade.id, reason: text, engineScore: reading.score, engineStatus: reading.status, createdAt: new Date().toISOString() };
    return saveDeviceReason(owner, trade.id, entry) ? keep(entry) : refuse('This browser would not store your reason.');
  };

  const remove = async (trade: Trade): Promise<boolean> => {
    setError(null);
    if (!onDeviceOnly(trade.id)) {
      const res = await fetch('/api/trades/reasons', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeLogId: trade.id }),
      });
      const data = (await res.json()) as ReasonsResponse;
      if (!data.ok) return refuse(data.error ?? 'Could not remove your reason. Try again.');
    }
    if (!saveDeviceReason(owner, trade.id, null)) return refuse('This browser would not remove your reason.');
    setReasons((list) => (list ?? []).filter((r) => r.tradeLogId !== trade.id));
    return true;
  };

  return (
    <section aria-label="Decision journal" className="grid gap-[8px]">
      {error && <p role="alert" className="text-xs text-negative-soft">{error}</p>}
      {!reasons && !error && <span aria-hidden className={`block h-[84px] ${SKELETON}`} />}
      {!reasons && undo ? <div>{undo}</div> : null}
      {reasons && (
        <ul>
          {trades.map((trade) => (
            <Entry
              key={trade.id}
              trade={trade}
              saved={reasons.find((r) => r.tradeLogId === trade.id)}
              onSave={(text) => save(trade, text)}
              onRemove={() => remove(trade)}
              undo={undo}
            />
          ))}
        </ul>
      )}
      {/* A reason is kept with the score at the time. Said once under the log, never on each entry. */}
      {reasons?.some((r) => r.engineScore !== null && trades.some((trade) => trade.id === r.tradeLogId)) && <ScoreLabel />}
      {/* Solo's page says this once, under the log. An account's page does not, so a reason kept here says so. */}
      {reasons && owner && !account && <p className="text-xs leading-4 text-ink-3">Saved on this device only.</p>}
    </section>
  );
}
