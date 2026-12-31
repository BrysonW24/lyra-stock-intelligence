'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { requestScoreHistory } from '@/components/wire/score-history';
import type { Split } from '@/lib/holding-splits';
import type { ScoreDay } from '@/lib/live-signals';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioJson } from '@/lib/request-portfolio-json';
import type { EvidenceRead } from '@/lib/research-evidence-types';
import { needsScoreDays, QUESTIONS_EVENT, readQuestions, storeCrossed, storeFound, tickerNow, withHits, type Figures, type Limit, type QuestionsRead } from '@/lib/research-questions';
import { splitFactorSince } from '@/lib/saved-price-since';

/** The stored questions, kept in step with this tab and the others. Null until this browser has been read. */
export function useQuestions(): QuestionsRead | null {
  const [read, setRead] = useState<QuestionsRead | null>(null);
  useEffect(() => {
    const sync = () => {
      const next = readQuestions();
      // A list that was read stays on screen if a later read fails, and goes when its reader has.
      setRead((was) => (next.state === 'unread' && was ? { ...next, items: was.items } : next));
    };
    sync();
    window.addEventListener(QUESTIONS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(QUESTIONS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return read;
}

/** What one look brought: the read, 'failed' when nothing came back, 'none' on a copy that stores nothing to look in. */
export type Look = EvidenceRead | 'failed' | 'none';

const KEEP_MS = 10 * 60_000;
/** The route's limit for one request. */
const BATCH = 12;
const kept = new Map<string, { at: number; look: Look }>();

/** For tests: a look is otherwise kept for ten minutes. */
export const forgetLooks = () => kept.clear();

async function lookFor(symbols: string[]): Promise<void> {
  const batches = Array.from({ length: Math.ceil(symbols.length / BATCH) }, (_, i) => symbols.slice(i * BATCH, (i + 1) * BATCH));
  await Promise.all(batches.map(async (batch) => {
    const answer = await requestPortfolioJson<{ stored?: boolean; evidence?: Record<string, EvidenceRead | null> }>('/api/research/evidence', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ symbols: batch }),
    });
    for (const symbol of batch) kept.set(symbol, { at: Date.now(), look: answer?.stored === false ? 'none' : answer?.evidence?.[symbol] ?? 'failed' });
  }));
}

const wasRead = (look: Look | undefined): look is EvidenceRead => typeof look === 'object';

/**
 * Looks for new evidence on every open question, by ticker alone, and keeps what it finds with the question.
 * `only` looks for one company. `keeps` is false when what was found could not be stored on this device.
 */
export function useEvidence(read: QuestionsRead | null, only?: string): { looks: ReadonlyMap<string, Look>; looking: boolean; keeps: boolean; again: () => void } {
  const [looks, setLooks] = useState<ReadonlyMap<string, Look>>(new Map());
  const [looking, setLooking] = useState(false);
  const [keeps, setKeeps] = useState(true);
  const [turn, setTurn] = useState(0);

  const open = (read?.state === 'read' ? read.items : []).filter((item) => !item.closed);
  const key = [...new Set(open.flatMap((item) => tickerNow(item.symbol) ?? []))].filter((symbol) => !only || symbol === tickerNow(only)).sort().join(',');
  // A question just saved has had no look of its own, though its company may have.
  const unseen = open.filter((item) => item.seen === undefined).map(({ id }) => id).join(',');

  useEffect(() => {
    const symbols = key.split(',').filter(Boolean);
    if (symbols.length === 0) return;
    let live = true;
    const due = symbols.filter((symbol) => {
      const was = kept.get(symbol);
      return !was || !wasRead(was.look) && was.look !== 'none' || Date.now() - was.at > KEEP_MS;
    });
    const settle = (fresh: string[]) => {
      if (!live) return;
      const found = Object.fromEntries(symbols.flatMap((symbol) => {
        const look = kept.get(symbol)?.look;
        return wasRead(look) && (fresh.includes(symbol) || unseen) ? [[symbol, look]] : [];
      }));
      if (Object.keys(found).length > 0) setKeeps(storeFound(found));
      setLooks(new Map(symbols.flatMap((symbol) => { const was = kept.get(symbol); return was ? [[symbol, was.look] as const] : []; })));
      setLooking(false);
    };
    if (due.length === 0) {
      settle([]);
      return;
    }
    setLooking(true);
    void lookFor(due).then(() => settle(due));
    return () => { live = false; };
  }, [key, unseen, turn]);

  const again = useCallback(() => {
    for (const symbol of key.split(',')) if (!wasRead(kept.get(symbol)?.look) || (kept.get(symbol)!.look as EvidenceRead).failed.length > 0) kept.delete(symbol);
    setTurn((n) => n + 1);
  }, [key]);
  return { looks, looking, keeps, again };
}

/** A year of closes and the split history for one company. Null is not read, never "none". */
export interface Prices { closes: ClosesBySymbol[string]; splits: Split[] | null }
/** The most names the split history answers for at once. */
const SPLIT_BATCH = 30;

export async function readPrices(symbols: string[]): Promise<Record<string, Prices>> {
  const batches = Array.from({ length: Math.ceil(symbols.length / SPLIT_BATCH) }, (_, i) => symbols.slice(i * SPLIT_BATCH, (i + 1) * SPLIT_BATCH));
  const [closes, ...answers] = await Promise.all([
    requestHoldingCloses(symbols.join(','), '1y'),
    ...batches.map((batch) => requestPortfolioJson<{ actions?: Record<string, { splits?: Split[] } | null> }>('/api/holdings/actions', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbols: batch }),
    })),
  ]);
  return Object.fromEntries(symbols.map((symbol) => {
    const splits = answers.find((answer) => answer?.actions?.[symbol])?.actions?.[symbol]?.splits;
    return [symbol, { closes: closes?.[symbol] ?? null, splits: Array.isArray(splits) ? splits : null }];
  }));
}

/** The route reads one name at a time and answers 20 a minute, so a long list asks a few at once. */
const SCORES_AT_ONCE = 4;

/** The score at each finished close of the last three months, by company. Null when it was not read; absent until it is. `symbols` is joined by commas. */
export function useScoreDays(symbols: string): { days: Record<string, ScoreDay[] | null>; again: () => void } {
  const [days, setDays] = useState<Record<string, ScoreDay[] | null>>({});
  const next = symbols.split(',').filter((symbol) => symbol && !(symbol in days)).slice(0, SCORES_AT_ONCE).join(',');
  useEffect(() => {
    if (!next) return;
    let live = true;
    const asked = next.split(',');
    void Promise.all(asked.map(requestScoreHistory)).then((answers) => {
      if (live) setDays((was) => ({ ...was, ...Object.fromEntries(asked.map((symbol, i) => [symbol, answers[i]!])) }));
    });
    return () => { live = false; };
  }, [next]);
  const again = useCallback(() => setDays((was) => Object.fromEntries(Object.entries(was).filter(([, read]) => read))), []);
  return { days, again };
}

const priceRead = (prices: Prices | undefined): boolean => Boolean(prices?.closes) && prices!.splits !== null;

/**
 * The limits of every open question, looked at away from its own page, so one that was crossed is noticed without
 * opening it. `scores` holds the scan's score by ticker, or is null when the scan was not read. `only` looks for one
 * company. `limits` is by question; one in `unchecked` has a limit whose price or score did not load,
 * and one in `unscored` has a score limit on a company the scan gave no score.
 */
export function useLimits(read: QuestionsRead | null, scores: Record<string, Figures> | null, only?: string): {
  limits: ReadonlyMap<string, Limit[]>; unchecked: ReadonlySet<string>; unscored: ReadonlySet<string>; checking: ReadonlySet<string>; again: () => void;
} {
  const [prices, setPrices] = useState<Record<string, Prices>>({});
  const items = read?.items;
  const watched = useMemo(() => (items ?? []).flatMap((item) => {
    const symbol = tickerNow(item.symbol);
    const waits = (kind: 'price' | 'score') => item.limits.some((limit) => limit.kind === kind && !limit.hit);
    return item.closed || !symbol || (only && symbol !== tickerNow(only)) ? [] : [{ item, symbol, price: waits('price'), score: waits('score') }];
  }), [items, only]);
  const due = [...new Set(watched.filter(({ symbol, price }) => price && !prices[symbol]).map(({ symbol }) => symbol))].sort().join(',');

  const behind = [...new Set(watched.filter(({ item, symbol }) => needsScoreDays(item, scores?.[symbol] ?? {})).map(({ symbol }) => symbol))].sort().join(',');
  const { days, again: scoresAgain } = useScoreDays(behind);

  useEffect(() => {
    if (!due) return;
    let live = true;
    void readPrices(due.split(',')).then((found) => { if (live) setPrices((was) => ({ ...was, ...found })); });
    return () => { live = false; };
  }, [due]);

  const looked = useMemo(() => {
    const limits = new Map<string, Limit[]>();
    const crossed = new Map<string, Limit[]>();
    const unchecked = new Set<string>();
    const unscored = new Set<string>();
    const checking = new Set<string>();
    for (const { item, symbol, price, score } of watched) {
      const known = prices[symbol];
      const now = withHits(item, known?.closes ?? null, (day) => (known?.splits ? splitFactorSince(known.splits, day, null) : null), scores?.[symbol] ?? {}, days[symbol] ?? null);
      limits.set(item.id, now);
      if (now.some((limit, index) => limit !== item.limits[index])) crossed.set(item.id, now);
      const older = needsScoreDays(item, scores?.[symbol] ?? {});
      if ((price && !known) || (older && days[symbol] === undefined)) checking.add(item.id);
      else if ((price && !priceRead(known)) || (score && scores === null) || (older && days[symbol] === null)) unchecked.add(item.id);
      if (score && scores !== null && scores[symbol]?.score === undefined) unscored.add(item.id);
    }
    return { limits, crossed, unchecked, unscored, checking };
  }, [watched, prices, scores, days]);

  // A crossing is kept with its question, so it is still said once the price comes back.
  useEffect(() => {
    if (looked.crossed.size > 0) storeCrossed(looked.crossed);
  }, [looked]);

  const again = useCallback(() => {
    setPrices((was) => Object.fromEntries(Object.entries(was).filter(([, one]) => priceRead(one))));
    scoresAgain();
  }, [scoresAgain]);
  return { limits: looked.limits, unchecked: looked.unchecked, unscored: looked.unscored, checking: looked.checking, again };
}
