'use client';

import { useCallback, useEffect, useState } from 'react';
import type { NoteSavedReply } from '@/app/api/trading/pretend-trades/notes/route';
import { NOTES_ADDRESS } from '@/components/practice/ReasonQuestions';
import type { KeptReview, ReviewGiven, TradeNotesRead } from '@/lib/trading/paper-reasons';

/** What the signed-in reader wrote about their own pretend trades, for Did it pay, Practice review and the Trade log. */
export type TradeNotesState = TradeNotesRead | { state: 'loading' };

/** A read or a save slower than this is told as a failed one. */
const LIMIT_MS = 20_000;

/** Not asked for at all when `wanted` is false: a visitor, or a site with no accounts, has none. */
export function useTradeNotes(wanted: boolean): { notes: TradeNotesState; retry: () => void; review: (tradeId: string, given: ReviewGiven) => Promise<boolean> } {
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<TradeNotesState>({ state: 'loading' });
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    fetch(NOTES_ADDRESS, { cache: 'no-store', signal: AbortSignal.timeout(LIMIT_MS) })
      .then((response) => response.json() as Promise<TradeNotesRead>)
      .then((reply) => {
        if (!live) return;
        const whole = reply?.state === 'ready' && Boolean(reply.reasons) && Boolean(reply.reviews);
        setRead(whole || reply?.state === 'off' || reply?.state === 'signed_out' ? reply : { state: 'failed' });
      })
      .catch(() => {
        if (live) setRead({ state: 'failed' });
      });
    return () => {
      live = false;
    };
  }, [wanted, attempt]);
  const retry = useCallback(() => {
    setRead({ state: 'loading' });
    setAttempt((value) => value + 1);
  }, []);
  /** True once it is kept. The page then shows it as kept, without reading everything again. */
  const review = useCallback(async (tradeId: string, given: ReviewGiven): Promise<boolean> => {
    try {
      const response = await fetch(NOTES_ADDRESS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'review', tradeId, review: given }),
        signal: AbortSignal.timeout(LIMIT_MS),
      });
      const reply = (await response.json()) as NoteSavedReply<KeptReview>;
      if (!reply?.ok) return false;
      // One kept before this save stands, so it is the one shown.
      const kept = reply.kept ?? { change: given.change, note: given.note ?? null, reviewedAt: new Date().toISOString() };
      setRead((now) =>
        now.state === 'ready' ? { ...now, reviews: { ...now.reviews, [tradeId]: kept } } : now,
      );
      return true;
    } catch {
      return false;
    }
  }, []);
  return { notes: wanted ? read : { state: 'off' }, retry, review };
}
