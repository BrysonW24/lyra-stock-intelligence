'use client';

import { Check, Minus, X } from 'lucide-react';
import { useState } from 'react';
import { Action, EmptyState, ICON, ListCard, Notice } from '@/components/ScreenKit';
import { Chips, TextArea } from '@/components/ScreenKitForms';
import { LookAgainDays } from '@/components/practice/LookAgainDays';
import { WordsRow } from '@/components/practice/ReasonQuestions';
import type { TradeNotesState } from '@/components/track-record/useTradeNotes';
import { exchangeOf } from '@/lib/market-calendar';
import { moneyNamed } from '@/lib/money-named';
import { tradeCurrency } from '@/lib/symbols';
import type { TradePrices } from '@/lib/trading/did-it-pay-prices';
import { CHANGES, WORDS_MAX, changeLabel, checkWrongIf, finishOf, reviewIsLate, wrongIfWords, type Change, type KeptReason, type ReviewGiven, type WrongCheck } from '@/lib/trading/paper-reasons';
import type { PretendTrade } from '@/lib/trading/pretend-trades';
import { exchangeDay } from '@/lib/trading/trade-splits';
import { dayOf, moveWords } from './PretendTrades';

/**
 * The reader's reason beside what happened, then what they would change (practice-why-boxes-v3.html), on "Did it
 * pay?". The reason is as they wrote it. Lyra checks a stop and the index fund against the prices, never their own
 * words. No choice is made for them, and a review is kept once.
 */

type Money = (value: number) => string;

/** What was found, in one line and the figure it came from. */
function checkWords(check: WrongCheck, symbol: string, money: Money, now: Date): { icon: typeof Check; line: string; under: string } {
  switch (check.found) {
    case 'under':
      return { icon: X, line: 'It did', under: `Closed at ${money(check.close)}, ${dayOf(check.on, now)}` };
    case 'never_under':
      return { icon: Check, line: 'It never did', under: `Lowest close ${money(check.lowest)}, ${dayOf(check.on, now)}` };
    case 'trailed':
    case 'did_not_trail':
      return { icon: check.found === 'trailed' ? X : Check, line: check.found === 'trailed' ? 'It did' : 'It did not', under: `${symbol} ${moveWords(check.pct).text}, fund ${moveWords(check.fundPct).text}, to ${dayOf(check.on, now)}` };
    case 'own_words':
      return { icon: Minus, line: 'Only you can say', under: 'Lyra does not check your own words' };
    case 'not_known':
      return { icon: Minus, line: 'Lyra could not check this', under: 'A price is missing' };
  }
}

function Checked({ trade, reason, check, waiting, stop, money, now }: { trade: PretendTrade; reason: KeptReason; check: WrongCheck | null; waiting: boolean; stop: string | null; money: Money; now: Date }) {
  const wrong = wrongIfWords(reason, stop);
  const found = check ? checkWords(check, trade.symbol, money, now) : null;
  const Icon = found?.icon ?? Minus;
  return (
    <ListCard title="Your reason, checked">
      {wrong ? <WordsRow name="Wrong if">{wrong}</WordsRow> : null}
      {wrong && waiting ? <li role="status" className="border-b border-line py-[10px] text-sub text-ink-3 last:border-b-0">Checking the daily prices</li> : null}
      {found && !waiting ? <WordsRow mark={<Icon aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-2" />} under={found.under}>{found.line}</WordsRow> : null}
      {reason.why ? <WordsRow name={`You wrote, ${trade.reasonWrittenOn ? dayOf(trade.reasonWrittenOn, now) : writtenOn(trade, reason.writtenAt, now)}`}>{reason.why}</WordsRow> : null}
      {!wrong && !reason.why ? <WordsRow>You picked a day to look again</WordsRow> : null}
    </ListCard>
  );
}

/** The day something was written, on the share's own exchange, so it reads as the buy's day does. */
export const writtenOn = (trade: Pick<PretendTrade, 'symbol'>, at: string, now: Date): string => dayOf(exchangeDay(new Date(at), exchangeOf(trade.symbol)), now);

function Choices({ onSave }: { onSave: (given: ReviewGiven) => Promise<boolean> }) {
  const [change, setChange] = useState<Change | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const save = async () => {
    if (!change || state === 'saving') return;
    setState('saving');
    const words = note.trim();
    // Kept, this whole part is replaced by the review itself, so there is nothing to set here.
    if (!(await onSave({ change, ...(words ? { note: words } : {}) }))) setState('failed');
  };
  return (
    <>
      <ListCard title="What would you change?">
        <li className="space-y-[12px] pb-[12px]">
          <Chips<Change> label="What would you change?" value={change} options={CHANGES.map(({ value, label }) => ({ value, label }))} onChange={setChange} />
          <TextArea label="A note to yourself, if you like" value={note} onChange={setNote} input={{ maxLength: WORDS_MAX }} />
        </li>
      </ListCard>
      {state === 'failed' ? <Notice kind="caution" headline="Your review was not saved." lines={['Your words are still here.']} /> : null}
      <Action block disabled={!change || state === 'saving'} onClick={() => void save()}>{state === 'saving' ? 'Saving...' : 'Save my review'}</Action>
    </>
  );
}

export interface TradeReviewProps {
  trade: PretendTrade;
  notes: TradeNotesState;
  /** The share's daily closes. Null while they are read, or when they could not be. */
  prices: Pick<TradePrices, 'share'> | null;
  /** The closes are still being read, so a stop is not called unchecked yet. */
  pricesWait: boolean;
  onRetry: () => void;
  onSave: (given: ReviewGiven) => Promise<boolean>;
  now: Date;
}

export function TradeReview({ trade, notes, prices, pricesWait, onRetry, onSave, now }: TradeReviewProps) {
  const [opened, setOpened] = useState(false);
  if (notes.state === 'failed') {
    return (
      <>
        <Notice kind="trouble" headline="Your reason and review did not load." lines={['Nothing was lost.']} />
        <Action block quiet onClick={onRetry}>Try again</Action>
      </>
    );
  }
  // Loading says nothing: most trades have no reason, and the answer above does not wait for one.
  if (notes.state !== 'ready') return null;
  const reason = notes.reasons[trade.id] ?? null;
  const review = notes.reviews[trade.id] ?? null;
  const money: Money = (value) => moneyNamed(value, trade.currency ?? tradeCurrency(trade.symbol));
  const stop = trade.stop ? money(trade.stop.price) : null;
  const finish = finishOf(trade, reason);
  if (!finish) {
    if (!reason) return null;
    const wrong = wrongIfWords(reason, stop);
    const days = trade.steps.flatMap((step) => (step.dueOn ? [{ days: step.days, on: step.dueOn }] : []));
    return (
      <ListCard title="Your reason, kept as written">
        {reason.why ? <WordsRow name="Why">{reason.why}</WordsRow> : null}
        {wrong ? <WordsRow name="Wrong if">{wrong}</WordsRow> : null}
        {days.length ? <li className="py-[8px]"><LookAgainDays from={trade.countedFrom} days={days} value={reason.lookAgainDays} /></li> : null}
      </ListCard>
    );
  }
  // With no reason written, or a trade from before Lyra asked for one, no review was ever due.
  const late = reason !== null && !review && reviewIsLate(trade, finish, now);
  return (
    <>
      {late ? <Notice kind="caution" headline={`Your review was due ${dayOf(finish.on, now)}.`} lines={['It stays here until you do it.']} /> : null}
      {reason ? (
        <Checked trade={trade} reason={reason} check={checkWrongIf(trade, reason, finish, prices)} waiting={reason.wrongIf === 'stop' && pricesWait} stop={stop} money={money} now={now} />
      ) : (
        <ListCard title="Your reason">
          <li><EmptyState line="You did not write one" second="The result still counts." /></li>
        </ListCard>
      )}
      {review ? (
        <ListCard title="Your review">
          <WordsRow name="What you would change">{changeLabel(review.change)}</WordsRow>
          {review.note ? <WordsRow name={`You wrote, ${writtenOn(trade, review.reviewedAt, now)}`}>{review.note}</WordsRow> : null}
        </ListCard>
      ) : late && !opened ? (
        <Action block onClick={() => setOpened(true)}>Do my review</Action>
      ) : (
        <Choices onSave={onSave} />
      )}
    </>
  );
}
