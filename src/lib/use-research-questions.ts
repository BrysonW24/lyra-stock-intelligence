'use client';

import { useCallback, useEffect, useState } from 'react';
import { requestPortfolioJson } from '@/lib/request-portfolio-json';
import type { EvidenceRead } from '@/lib/research-evidence-types';
import { QUESTIONS_EVENT, readQuestions, storeFound, tickerNow, type QuestionsRead } from '@/lib/research-questions';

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
