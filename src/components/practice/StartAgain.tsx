'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingBar } from '@/components/LoadingBars';
import { post, type Refused } from '@/components/practice/PretendTradeSheet';
import { ORDERS_ADDRESS } from '@/components/practice/waiting-ticket';
import { Action, ListCard, Notice, PlainRow, Tag } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { moneyNamed } from '@/lib/money-named';
import type { StartAgainOffer } from '@/lib/trading/practice-shorts';
import { lostWords } from '@/lib/trading/short-rules';

type Step = { at: 'reading' } | { at: 'stopped'; headline: string; lines?: string[]; signIn?: boolean; /** Kept under the notice, as drawn, when nothing was changed: it is all still so. */ offer?: StartAgainOffer } | { at: 'ready'; offer: StartAgainOffer };

/** What the next account starts with, what is closed first, and the last account as it will be kept. */
function WhatItDoes({ offer: { starts, open, count, last } }: { offer: StartAgainOffer }) {
  return (
    <ListCard label="What starting again does">
      <PlainRow tall name="You start with" second="Pretend money" value={moneyNamed(starts.cash, starts.currency)} />
      <PlainRow tall name="Still open" second={open.length ? open.join(', ') : 'Closed first, at the last close'} value={count ? String(count) : 'Nothing'} valueNote={count ? 'Closed first' : undefined} />
      <PlainRow tall name="Last account" second={last.lost ? lostWords(last.lost, (amount) => moneyNamed(amount, last.currency)) : 'Kept to look back on'} value={moneyNamed(last.worth, last.currency)} tone={last.worth < 0 ? 'down' : 'flat'} valueNote={last.lost ? 'Kept' : undefined} />
    </ListCard>
  );
}

/**
 * "Start again?" (practice-account-orders-v3-b.html, S7 and S11): what the next practice account starts with, what is
 * closed first, and that the last one is kept with its loss. It is offered only once a loss has gone past nought.
 */
export function StartAgain({ onClose, onStarted }: { onClose: () => void; onStarted: () => void }) {
  const [step, setStep] = useState<Step>({ at: 'reading' });
  const [starting, setStarting] = useState(false);
  const turn = useRef(0);
  const body = useRef<HTMLDivElement>(null);
  const read = useCallback(async () => {
    const mine = ++turn.current;
    const reply = await post<StartAgainOffer>({ action: 'start_again_offer' }, ORDERS_ADDRESS);
    if (mine !== turn.current) return;
    if (reply?.answer.ok) return setStep({ at: 'ready', offer: reply.answer });
    const refused = reply?.answer as Refused | undefined;
    setStep({ at: 'stopped', headline: refused?.reason ?? 'Lyra could not start again just now.', lines: refused?.reason ? refused.lines : ['Nothing was changed.'], signIn: refused?.signIn });
  }, []);
  useEffect(() => {
    void read();
    return () => void (turn.current += 1);
  }, [read]);

  const again = () => {
    setStep({ at: 'reading' });
    void read();
  };
  const start = async (offer: StartAgainOffer) => {
    if (starting) return;
    const mine = ++turn.current;
    setStarting(true);
    const reply = await post<{ ok: true }>({ action: 'start_again', account: offer.account }, ORDERS_ADDRESS);
    if (mine !== turn.current) return;
    setStarting(false);
    if (reply?.answer.ok) return onStarted();
    const refused = reply?.answer as (Refused & { changed?: true }) | undefined;
    // With no answer it may have been done. Asking again finds out, and never opens two.
    setStep({ at: 'stopped', headline: refused?.reason ?? 'Lyra did not get an answer.', lines: refused?.reason ? refused.lines : ['Your practice account shows whether it started again.'], signIn: refused?.signIn, ...(reply?.status === 200 && refused?.reason && !refused.changed ? { offer } : {}) });
    body.current?.focus();
  };

  return (
    <div className="space-y-3">
      <PageHeader title="Start again?" onBack={() => { if (!starting) onClose(); }} />
      <div><Tag>Pretend money</Tag></div>
      <div ref={body} tabIndex={-1} className="space-y-3 outline-none">
        {step.at === 'reading' ? (
          <div aria-busy="true" className="space-y-3">
            <LoadingBar className="h-[180px] w-full" />
            <p role="status" className="text-center text-sub text-ink-3">Reading your practice account...</p>
          </div>
        ) : step.at === 'stopped' ? (
          <>
            <Notice kind={step.signIn ? 'caution' : 'trouble'} headline={step.headline} lines={step.lines} />
            {step.offer ? <WhatItDoes offer={step.offer} /> : null}
            {step.signIn ? <Action block href="/auth/login">Sign in</Action> : <Action block onClick={again}>Try again</Action>}
            <Action block quiet onClick={onClose}>See your practice account</Action>
          </>
        ) : (
          <>
            <WhatItDoes offer={step.offer} />
            <Action block disabled={starting} onClick={() => void start(step.offer)}>{starting ? 'Starting again...' : 'Start again with pretend money'}</Action>
            <Action block quiet disabled={starting} onClick={onClose}>Not now</Action>
          </>
        )}
      </div>
      <p className="text-center text-xs text-ink-3">No real money and no real order.</p>
    </div>
  );
}
