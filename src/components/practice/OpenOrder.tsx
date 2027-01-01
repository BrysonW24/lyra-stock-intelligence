'use client';

import { BuyCancelled, OpenLine } from '@/components/practice/OpenBuy';
import { Action, HeadlineFigure, KeyValueRow, ListCard, Notice } from '@/components/ScreenKit';
import { dayInWords } from '@/lib/local-day';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import { openedAt } from '@/lib/trading/open-words';
import type { PracticeOpenView } from '@/lib/trading/practice-orders';

/**
 * The own screen of a practice buy that waits for the market to open (practice-next-open-v3.html, frames 4, 5, 7 and 8):
 * waiting, opened with no price yet, bought, not bought because the open cost too much, or cancelled.
 */

const shares = (count: number) => `${count.toLocaleString('en-AU', { maximumFractionDigits: 6 })} ${count === 1 ? 'share' : 'shares'}`;
const CARD = 'terminal-panel space-y-3 rounded-panel p-4';
/** Whole dollars, or to the cent where that would say nothing ("A$0"). */
const small = (amount: number, currency: string) => (Math.abs(amount) < 1 ? moneyNamed(amount, currency) : wholeMoneyNamed(amount, currency));

const ENDS: Record<PracticeOpenView['outcome']['state'], string> = { waiting: 'waiting', not_checked: 'waiting', saving: 'waiting', filled: 'bought', short: 'not bought', ended: 'not bought', cancelled: 'cancelled' };
export const openSub = (order: PracticeOpenView) => `${order.symbol} · ${ENDS[order.outcome.state]}`;

/** The price when Buy was pressed, then a step to the price it got: up, down or level. */
function PriceStep({ pressed, got, share }: { pressed: number; got: number; share: (value: number) => string }) {
  const [from, to] = got > pressed ? [66, 34] : got < pressed ? [34, 66] : [50, 50];
  const words = 'absolute whitespace-nowrap leading-[16px]';
  return (
    <div role="img" aria-label={`${share(pressed)} when you pressed Buy, and ${share(got)} at the open`} data-price-step className="relative h-[100px]">
      <div aria-hidden>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d={`M3 ${from}H50V${to}H97`} fill="none" className="stroke-series-1" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute left-[3%] h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-series-1 bg-panel" style={{ top: from }} />
        <span className="absolute left-1/2 h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-series-1" style={{ top: to }} />
        <span className={`${words} left-0 text-xs text-ink-2`} style={{ top: from - 28 }}>{share(pressed)}</span>
        <span className={`${words} left-0 text-xs text-ink-3`} style={{ top: from + 12 }}>When you pressed Buy</span>
        <span className={`${words} right-0 text-sub font-semibold text-ink`} style={{ top: to - 28 }}>{share(got)}</span>
        <span className={`${words} right-0 text-xs text-ink-3`} style={{ top: to + 10 }}>At the open</span>
      </div>
    </div>
  );
}

/** What it would cost against the practice cash there was. */
function ShortBars({ cost, cash, money }: { cost: number; cash: number; money: (amount: number) => string }) {
  const bars = [{ name: 'It would cost', amount: cost, look: 'bg-accent' }, { name: 'Your practice cash', amount: cash, look: 'bg-series-1' }];
  return (
    <div role="img" aria-label={`It would cost ${money(cost)}, and your practice cash was ${money(cash)}`} className="space-y-[12px]">
      {bars.map(({ name, amount, look }) => (
        <div key={name} aria-hidden>
          <p className="flex justify-between gap-[12px] text-xs"><span className="text-ink-2">{name}</span><b className="font-semibold tabular-nums text-ink">{money(amount)}</b></p>
          <div className={`mt-[6px] h-[12px] rounded-full ${look}`} style={{ width: `${Math.max(2, (Math.max(0, amount) / cost) * 100)}%` }} />
        </div>
      ))}
    </div>
  );
}

export function OpenOrder({ order, share, cancelling, trouble, onCancel, onRetry, onClose, onFewer }: {
  order: PracticeOpenView; share: (value: number) => string; cancelling: boolean; trouble: string; onCancel: () => void; onRetry: () => void; onClose: () => void;
  /** The ticket with this company, to pick a smaller amount. It buys nothing. */
  onFewer: () => void;
}) {
  const { outcome, opens, quantity, pressed, setAside } = order;
  const own = order.currency ?? 'unknown';
  const kept = setAside ? wholeMoneyNamed(setAside.amount, setAside.currency) : null;
  const split = order.split ? <p data-split className="text-xs text-ink-3">The share has split since you pressed Buy, so this is in today&apos;s shares.</p> : null;
  const account = <Action block quiet onClick={onClose}>See your practice account</Action>;

  if (outcome.state === 'cancelled') return <BuyCancelled free={kept ?? undefined} />;

  if (outcome.state === 'filled') {
    const gap = pressed === null ? 0 : Math.round((outcome.price - pressed) * 100) / 100;
    return (
      // On a laptop the price is the wide column, with what was bought and paid beside it.
      <div data-open-bought className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-[16px]">
        <section className={`${CARD} lg:col-start-2`}><HeadlineFigure label="Bought at the open" value={shares(quantity)} note={openedAt(outcome.at)} />{split}</section>
        {pressed === null ? null : (
          <section aria-label="The price you got" className={`${CARD} lg:col-start-1 lg:row-span-2 lg:row-start-1`}>
            <h2 className="text-body font-[650] text-ink">The price you got</h2>
            <PriceStep pressed={pressed} got={outcome.price} share={share} />
            <p className="text-sub text-ink-2">{gap === 0 ? 'The same as when you pressed Buy.' : `${share(Math.abs(gap))} a share ${gap > 0 ? 'more' : 'less'} than when you pressed Buy.`}</p>
            <p className="text-xs text-ink-3">The opening price with 0.1% added, since a real buy can cost more.</p>
          </section>
        )}
        <div className="lg:col-start-2">
          <ListCard label="What it cost">
            <KeyValueRow label="Paid" second={`With the ${small(outcome.costs, own)} cost`} value={wholeMoneyNamed(outcome.paid, own)} />
            {order.score === null ? null : <KeyValueRow label="Lyra's score when you pressed" second="Kept for the result" value={String(Math.round(order.score))} />}
          </ListCard>
        </div>
      </div>
    );
  }

  if (outcome.state === 'short') {
    const { by } = outcome;
    const money = (amount: number) => wholeMoneyNamed(amount, by?.currency ?? own);
    // The share's price is in its own money, so its cost is only told apart where the account is kept in the same.
    const costs = by && by.currency === own ? `the ${small(by.cost - by.price * quantity, own)} cost` : 'the fee and currency cost';
    return (
      <>
        <Notice kind="caution" headline="Nothing was bought." lines={['The open cost more than your practice cash.']} />
        {by && by.cost > by.cash ? (
          <section className={CARD}>
            <h2 className="text-body font-[650] text-ink">{small(by.cost - by.cash, by.currency)} short</h2>
            <ShortBars cost={by.cost} cash={by.cash} money={money} />
            <div className="text-sub text-ink-2">
              {order.split ? null : <p>{shares(quantity)} at {share(by.price)}, with {costs}.</p>}
              {by.cash > 0 ? <p>Your {money(by.cash)} is free to use.</p> : null}
            </div>
          </section>
        ) : null}
        <Action block onClick={onFewer}>Try fewer shares</Action>
        {account}
      </>
    );
  }

  if (outcome.state === 'ended') {
    return (
      <>
        <Notice kind="caution" headline="Nothing was bought." lines={[`No opening price came by ${dayInWords(order.endsOn)}.`, ...(kept ? [`${kept} is free to use again.`] : [])]} />
        <Action block href="/radar">Find an idea to try</Action>
        {account}
      </>
    );
  }

  const saving = outcome.state === 'saving';
  const opened = outcome.state !== 'waiting' || outcome.opened;
  const splitsUnread = outcome.state === 'not_checked' && outcome.what === 'splits';
  return (
    <>
      {!opened ? null : (
        <Notice headline={saving ? 'Lyra could not save your buy just now.' : splitsUnread ? 'Lyra could not read whether the share has split.' : 'The opening price has not come in.'} lines={['Your buy is still waiting.']} />
      )}
      <section aria-label="Waiting for the open" className={CARD}>
        {opened ? null : <h2 className="text-body font-[650] text-ink">Waiting for the open</h2>}
        <OpenLine opens={opens} opened={opened} />
        <ul>
          <KeyValueRow label="Shares" value={quantity.toLocaleString('en-AU', { maximumFractionDigits: 6 })} />
          {kept ? <KeyValueRow label="Set aside" value={kept} /> : null}
        </ul>
        {split}
        {order.reasonKept ? <p className="text-xs text-ink-3">Your reason is kept with it.</p> : null}
      </section>
      {trouble ? <Notice kind="caution" headline={trouble} /> : null}
      {opened ? <Action block onClick={onRetry}>Try again</Action> : null}
      {saving ? null : <Action block quiet disabled={cancelling} onClick={onCancel}>{cancelling ? 'Cancelling...' : 'Cancel this buy'}</Action>}
    </>
  );
}
