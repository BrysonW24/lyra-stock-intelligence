'use client';

import type { ReactNode } from 'react';
import { Action, EmptyState, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { WordsRow } from '@/components/practice/ReasonQuestions';
import { SKELETON } from '@/components/phone/Figure';
import { useTradeNotes, type TradeNotesState } from '@/components/track-record/useTradeNotes';
import { writtenOn } from '@/components/track-record/TradeReview';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { REVIEW_PAGE, cannotShow, finishedWords, nextCheck, practiceReview, type ReviewGroup, type Side } from '@/lib/trading/paper-reasons';
import type { PretendTrade } from '@/lib/trading/pretend-trades';
import { didItPayHref } from '@/lib/trading/did-it-pay';
import { PRICE_ONLY, dayOf, moveWords, usePretendTrades, type PretendTradesState } from './PretendTrades';

/**
 * Practice review (practice-why-boxes-v3.html): every finished practice trade as one square, ahead of the index fund
 * or behind it, by the reason it was tried and by what the reader would change. Counts and never a rate: a handful of
 * one person's own trades cannot show what works, and the page says so. One group opens beside the lists on a laptop
 * and as its own screen on a phone.
 */
export type OpenGroup = { by: 'reason' | 'change'; key: string } | null;
const groupHref = (by: 'reason' | 'change', key: string) => `${REVIEW_PAGE}?${by}=${encodeURIComponent(key)}`;

const SQUARE: Record<Side, string> = {
  ahead: 'bg-positive',
  behind: 'bg-negative-tint shadow-[inset_0_0_0_2px_rgb(var(--lyra-negative-rgb))]',
  neither: 'shadow-[inset_0_0_0_2px_rgb(var(--lyra-line-strong-rgb))]',
};
const SAID: Record<Side, string> = { ahead: 'ahead', behind: 'behind', neither: 'neither' };
const Square = ({ side }: { side: Side }) => <i data-side={side} className={`block h-[16px] w-[16px] shrink-0 ${SQUARE[side]}`} />;

/** One square a trade. Said as counts, since the squares alone would be colour and shape. */
function Squares({ group }: { group: ReviewGroup }) {
  const said = (['ahead', 'behind', 'neither'] as const).map((side) => ({ side, n: group.trades.filter((each) => each.side === side).length })).filter(({ n }) => n > 0);
  return (
    <span role="img" aria-label={said.map(({ side, n }) => `${n} ${SAID[side]}`).join(', ')} className="flex max-w-[96px] flex-wrap justify-end gap-[4px]">
      {group.trades.map(({ trade, side }) => <Square key={trade.id} side={side} />)}
    </span>
  );
}

function Groups({ title, by, groups, open }: { title: string; by: 'reason' | 'change'; groups: ReviewGroup[]; open: OpenGroup }) {
  return (
    <ListCard title={title}>
      {groups.map((group) => (
        <PlainRow
          key={group.key}
          tall
          name={group.name}
          second={`${group.ahead} of ${group.trades.length} ahead`}
          mark={<Squares group={group} />}
          chevron
          href={groupHref(by, group.key)}
          picked={open?.by === by && open.key === group.key}
        />
      ))}
    </ListCard>
  );
}

/** The trades in one group, each to its own page, then what the reader wrote about them. */
function Opened({ group, now }: { group: ReviewGroup; now: Date }) {
  const written = group.trades.flatMap(({ trade, review }) => (review?.note ? [{ trade, note: review.note, at: review.reviewedAt }] : []));
  return (
    <div className="space-y-[12px]">
      <ListCard label={`${group.name}, ${finishedWords(group.trades.length)}`}>
        {group.trades.map(({ trade, finish }) => {
          const own = finish.move ? moveWords(finish.move.pct) : null;
          return (
            <PlainRow
              key={trade.id}
              tall
              name={trade.symbol}
              second={`Bought ${dayOf(trade.boughtOn, now)}`}
              value={own?.text ?? 'No price'}
              tone={own?.tone}
              strong
              valueNote={finish.move ? (finish.move.indexPct === null ? 'no fund price' : `fund ${moveWords(finish.move.indexPct).text}`) : undefined}
              chevron
              href={didItPayHref(trade.id)}
            />
          );
        })}
      </ListCard>
      {written.length ? (
        <ListCard title="What you wrote afterwards">
          {written.map(({ trade, note, at }) => <WordsRow key={trade.id} under={`${trade.symbol}, ${writtenOn(trade, at, now)}`}>{note}</WordsRow>)}
        </ListCard>
      ) : null}
      {/* On a phone the group is the whole screen. On a laptop the lists beside it say this. */}
      <p className="text-xs text-ink-3 lg:hidden">{PRICE_ONLY}</p>
    </div>
  );
}

function Keys({ level }: { level: boolean }) {
  return (
    <ul aria-label="What the squares mean" className="flex flex-wrap gap-x-[16px] gap-y-[4px] text-xs text-ink-2">
      <li className="flex items-center gap-[6px]"><Square side="ahead" />Ahead of the index fund</li>
      <li className="flex items-center gap-[6px]"><Square side="behind" />Behind it</li>
      {level ? <li className="flex items-center gap-[6px]"><Square side="neither" />Level, or no price</li> : null}
    </ul>
  );
}

function NothingFinished({ trades, now }: { trades: readonly PretendTrade[]; now: Date }) {
  const next = nextCheck(trades);
  return (
    <>
      <section className="terminal-panel rounded-panel pt-[24px]">
        <span aria-hidden className="flex justify-center gap-[4px]">{[1, 2, 3].map((each) => <Square key={each} side="neither" />)}</span>
        <EmptyState
          line="No practice trade has finished"
          second={next ? (next.first ? `Your first is checked on ${dayOf(next.on, now)}.` : `The next check is on ${dayOf(next.on, now)}.`) : trades.length ? undefined : 'Try an idea with pretend money first.'}
        />
      </section>
      <Action block href="/radar">Find an idea to try</Action>
    </>
  );
}

export function PracticeReviewView({ read, notes, open, onRetry, now = new Date() }: { read: PretendTradesState; notes: TradeNotesState; open: OpenGroup; onRetry: () => void; now?: Date }) {
  const frame = (sub: string, inside: ReactNode) => (
    <div data-follows-text className="mx-auto max-w-[1160px] space-y-[12px] pb-28 xl:pb-6">
      <PageHeader title="Practice review" sub={`Pretend money · ${sub}`} backHref="/trades" />
      {inside}
    </div>
  );
  if (read.state === 'signed_out' || notes.state === 'signed_out') {
    // With no accounts there is nobody to sign in, and a pretend trade made here is kept on this device, not on an account.
    if (!isSupabaseConfigured()) return frame('no accounts here', <EmptyState line="A review needs an account, and this copy of Lyra has none." />);
    return frame('signed out', <EmptyState line="A pretend trade is kept on an account." second="Sign in to see yours." action={<Action href="/auth/login">Sign in</Action>} />);
  }
  if (read.state === 'failed' || notes.state === 'failed') {
    return frame('not read', (
      <>
        <Notice kind="trouble" headline="Your practice trades did not load." lines={['Nothing was lost.']} />
        <Action block quiet onClick={onRetry}>Try again</Action>
      </>
    ));
  }
  if (read.state === 'loading' || notes.state === 'loading') {
    return frame('reading', (
      <>
        <p role="status" className="sr-only">Reading your practice trades</p>
        {['By reason to try it', 'By what you would change'].map((title) => (
          <ListCard key={title} title={title}>
            <li aria-hidden className="grid gap-[12px] pb-[12px]">{[1, 2, 3].map((row) => <span key={row} className={`block h-[36px] ${SKELETON}`} />)}</li>
          </ListCard>
        ))}
      </>
    ));
  }
  const trades = read.state === 'ready' ? read.trades : [];
  const kept = notes.state === 'ready';
  const review = practiceReview(trades, notes.state === 'ready' ? notes : { reasons: {}, reviews: {} });
  if (review.finished.length === 0) return frame('none finished', <NothingFinished trades={trades} now={now} />);
  const group = open ? (open.by === 'reason' ? review.byReason : review.byChange).find(({ key }) => key === open.key) ?? null : null;
  const count = review.finished.length;
  const lists = (
    <div className={`space-y-[12px] ${group ? 'max-lg:hidden' : ''}`}>
      <Keys level={review.finished.some(({ side }) => side === 'neither')} />
      <div className="grid items-start gap-[12px] lg:grid-cols-2">
        <Groups title="By reason to try it" by="reason" groups={review.byReason} open={open} />
        {/* Where no review can be kept, none is said to be missing. */}
        {kept ? <Groups title="By what you would change" by="change" groups={review.byChange} open={open} /> : null}
      </div>
      <Notice headline={cannotShow(count)} lines={['They can show what you keep doing.']} />
      <p className="text-xs text-ink-3">{PRICE_ONLY}</p>
    </div>
  );
  if (!group) return frame(finishedWords(count), lists);
  return (
    <div data-follows-text className="mx-auto max-w-[1160px] space-y-[12px] pb-28 xl:pb-6">
      {/* One name at a time: the group's own on a phone, where it is the whole screen, and the page's on a laptop. */}
      <div className="lg:hidden"><PageHeader title={group.name} sub={finishedWords(group.trades.length)} backHref={REVIEW_PAGE} /></div>
      <div className="max-lg:hidden"><PageHeader title="Practice review" sub={`Pretend money · ${finishedWords(count)}`} backHref="/trades" /></div>
      <div className="grid items-start gap-[16px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {lists}
        <Opened group={group} now={now} />
      </div>
    </div>
  );
}

/** The page: the signed-in reader's own trades and words, read in the browser and never drawn on the server. */
export function PracticeReview({ open }: { open: OpenGroup }) {
  const accounts = isSupabaseConfigured();
  const trades = usePretendTrades(accounts);
  const { notes, retry } = useTradeNotes(accounts);
  return (
    <PracticeReviewView
      read={trades.read}
      notes={notes}
      open={open}
      onRetry={() => {
        trades.retry();
        retry();
      }}
    />
  );
}
