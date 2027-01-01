'use client';

import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { LookAgainDays } from '@/components/practice/LookAgainDays';
import { WordsRow } from '@/components/practice/ReasonQuestions';
import { ListCard } from '@/components/ScreenKit';
import { NO_ANSWERS, wrongIfWords, type ReasonDraft } from '@/lib/trading/paper-reasons';
import type { OrderReason } from '@/lib/trading/practice-orders';

/**
 * The reader's reason on an order (practice-limit-reason-v3.html, the founder's yes of 1 Jan 2027): the answers while a
 * ticket is up, and the card on the order's own screen once it is placed. The words are fixed from then on, so the card
 * has nothing to press.
 */

/** "Your reason", open in place of a ticket. The answers stay when it is closed and when the kind of order is changed. */
export interface Reasoning {
  draft: ReasonDraft;
  setDraft: (draft: ReasonDraft) => void;
  asking: boolean;
  ask: () => void;
  leave: () => void;
  cameBack: RefObject<boolean>;
}

export function useReasoning(): Reasoning & { clear: () => void } {
  const [draft, setDraft] = useState<ReasonDraft>(NO_ANSWERS);
  const [asking, setAsking] = useState(false);
  const cameBack = useRef(false);
  return {
    draft, setDraft, asking, cameBack,
    ask: () => setAsking(true),
    leave: () => {
      cameBack.current = true;
      setAsking(false);
    },
    clear: () => setDraft(NO_ANSWERS),
  };
}

/**
 * The card, or null when there is nothing for it. `over`: the order ended and bought nothing, so only the reader's own
 * words are there. What Lyra would have checked is not, as there is no trade to check.
 */
export function reasonCard(reason: OrderReason | undefined, over = false): ReactNode {
  if (!reason) return null;
  const { given, bought } = reason;
  const wrong = over && given.wrongIf !== 'own' ? null : wrongIfWords(given, null);
  if (over && !given.why && !wrong) return null;
  return (
    <ListCard title="Your reason, as you wrote it">
      {given.why ? <WordsRow name="Why">{given.why}</WordsRow> : null}
      {wrong ? <WordsRow name="Wrong if">{wrong}</WordsRow> : null}
      {over ? <li className="py-[10px] text-xs text-ink-3">Nothing was bought, so there is nothing to check.</li>
        : bought && bought.days.length === 0 ? null
        : <li className="py-[8px]"><LookAgainDays from={bought?.on ?? null} days={bought?.days ?? []} value={given.lookAgainDays ?? null} bought /></li>}
    </ListCard>
  );
}

/** On a laptop what happened to the order is the wide column, with the reader's reason and what to press beside it. With no reason the screen is one column, as it was. */
export function BesideReason({ card, main, children }: { card: ReactNode; main: ReactNode; children?: ReactNode }) {
  if (!card) return <>{main}{children}</>;
  return (
    <div data-order-reason className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-x-[16px]">
      <div className="space-y-3">{main}</div>
      <div className="space-y-3">{card}{children}</div>
    </div>
  );
}
