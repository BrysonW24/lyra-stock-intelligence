'use client';

import { PenLine } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Action, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { Chips, TextArea } from '@/components/ScreenKitForms';
import { LookAgainDays } from '@/components/practice/LookAgainDays';
import { WORDS_MAX, answersIn, wrongIfWords, type ReasonDraft, type ReasonGiven, type WrongIf } from '@/lib/trading/paper-reasons';
import type { PaperTryChecks } from '@/lib/trading/paper-try';

/**
 * "Your reason", three quick questions inside "Try it with pretend money" (practice-why-boxes-v3.html, the founder's
 * yes of 31 Dec 2026). Each can be skipped and none is answered for the reader, so a buy is still two taps. The words
 * are kept as written once the trade is bought, and are never sent anywhere else.
 */

export const NOTES_ADDRESS = '/api/trading/pretend-trades/notes';

/** What was asked and answered in one sheet, kept with what it takes to show it and to save it again. */
export interface ReasonSent {
  orderId: string;
  given: ReasonGiven;
  /** The stop in words, for "It closes under US$175.00". */
  stop: string | null;
  from: string;
  days: PaperTryChecks['days'];
  /** An earlier save had been kept with other words, and those are the ones shown. */
  first?: boolean;
}
export type ReasonState = 'saving' | 'saved' | 'failed';

/**
 * The one new row on the buy sheet and the two tickets. `cameBack`: the reader has just left the questions, so their place
 * returns here. Without `onOpen` it only says what was answered: the words went with an order that cannot change now.
 */
export function ReasonRow({ given, onOpen, cameBack }: { given: ReasonGiven | null; onOpen?: () => void; cameBack: RefObject<boolean> }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!cameBack.current) return;
    cameBack.current = false;
    row.current?.querySelector('button')?.focus();
  }, [cameBack]);
  const answered = answersIn(given);
  return (
    <div ref={row}>
      <ListCard label="Your reason">
        <PlainRow icon={PenLine} name="Your reason" second={answered ? `${answered} of 3 answered` : '3 quick questions, or skip them'} {...(onOpen ? { chevron: true, onClick: onOpen } : {})} />
      </ListCard>
    </div>
  );
}

export function ReasonQuestions({ draft, stop, from, days, onChange, onDone }: {
  draft: ReasonDraft;
  /** The stop typed on the sheet, in words. With none, "It closes under" is not offered. */
  stop: string | null;
  /** Null for an order that waits for its price: nobody knows the day it buys. */
  from: string | null;
  days: PaperTryChecks['days'];
  onChange: (draft: ReasonDraft) => void;
  onDone: () => void;
}) {
  const choices: Array<{ value: WrongIf; label: string }> = [
    ...(stop ? [{ value: 'stop' as const, label: `It closes under ${stop}` }] : []),
    { value: 'fund', label: 'It trails the index fund' },
    { value: 'own', label: 'My own words' },
  ];
  return (
    <div className="space-y-3">
      <TextArea label="Why this one?" value={draft.why} onChange={(why) => onChange({ ...draft, why })} input={{ maxLength: WORDS_MAX }} />
      <div className="space-y-2">
        <h3 className="text-sub font-semibold text-ink">What would prove you wrong?</h3>
        {/* A second press takes the answer back, so a question can still be skipped. */}
        <Chips<WrongIf> label="What would prove you wrong?" value={draft.wrongIf === 'stop' && !stop ? null : draft.wrongIf} options={choices} onChange={(wrongIf) => onChange({ ...draft, wrongIf: wrongIf === draft.wrongIf ? null : wrongIf })} />
        {draft.wrongIf === 'own' ? (
          <TextArea label="What would prove you wrong, in your own words" value={draft.wrongWords} onChange={(wrongWords) => onChange({ ...draft, wrongWords })} input={{ maxLength: WORDS_MAX }} />
        ) : null}
        <p className="text-xs text-ink-3">{stop ? 'Lyra can check the first two.' : 'Lyra can check the first one.'}</p>
      </div>
      <div>
        <h3 className="text-sub font-semibold text-ink">When will you look again?</h3>
        <LookAgainDays from={from} days={days} value={draft.lookAgainDays} onChange={(picked) => onChange({ ...draft, lookAgainDays: picked === draft.lookAgainDays ? null : picked })} />
        {from === null ? <p className="text-xs text-ink-3">The dates are set when it buys.</p> : null}
      </div>
      <Action block onClick={onDone}>Done</Action>
      <p className="text-center text-xs text-ink-3">No real money and no real order.</p>
    </div>
  );
}

/** One line of the reader's words, or of what was found: a small name over it, never cut short. */
export function WordsRow({ name, children, mark, under }: { name?: string; children: ReactNode; mark?: ReactNode; under?: string }) {
  return (
    <li className="flex items-center gap-[12px] border-b border-line py-[10px] last:border-b-0">
      {mark}
      <span className="min-w-0 flex-1">
        {name ? <span className="block text-xs text-ink-3">{name}</span> : null}
        <b className="block break-words text-body font-semibold text-ink">{children}</b>
        {under ? <span className="block text-xs text-ink-3">{under}</span> : null}
      </span>
    </li>
  );
}

/** The reason on the sheet once the trade is bought: being kept, kept, or still here because it was not. */
export function ReasonAfterBuy({ sent, state, onAgain, onLeave }: { sent: ReasonSent; state: ReasonState; onAgain: (given: ReasonGiven) => void; onLeave: () => void }) {
  const [why, setWhy] = useState(sent.given.why ?? '');
  const { given } = sent;
  const wrong = wrongIfWords(given, sent.stop);
  if (state === 'failed') {
    const words = why.trim();
    const rest = { ...given };
    delete rest.why;
    const again: ReasonGiven = words ? { ...rest, why: words } : rest;
    return (
      <>
        <Notice kind="caution" headline="Your reason was not saved." lines={['The trade was.', 'Your words are still here.']} />
        {given.why ? <TextArea label="Why this one?" value={why} onChange={setWhy} input={{ maxLength: WORDS_MAX }} /> : null}
        {wrong ? <p className="break-words text-sub text-ink-2">Wrong if: {wrong}</p> : null}
        <Action block disabled={answersIn(again) === 0} onClick={() => onAgain(again)}>Save my reason again</Action>
        <Action block quiet onClick={onLeave}>Leave it out</Action>
      </>
    );
  }
  return (
    <>
      <ListCard title={state === 'saved' ? 'Your reason, kept as written' : 'Your reason'}>
        {given.why ? <WordsRow name="Why">{given.why}</WordsRow> : null}
        {wrong ? <WordsRow name="Wrong if">{wrong}</WordsRow> : null}
        <li className="py-[8px]"><LookAgainDays from={sent.from} days={sent.days} value={given.lookAgainDays ?? null} /></li>
      </ListCard>
      {sent.first ? <p className="text-xs text-ink-3">Your first words had already been kept, so they stay.</p> : null}
      <p role="status" className="text-xs text-ink-3">{state === 'saved' ? 'You can add a note later.' : 'Saving your reason...'}</p>
    </>
  );
}
