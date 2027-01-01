'use client';

import { useState, type ReactNode } from 'react';
import { Check, Clock } from 'lucide-react';
import { post, type Refused } from '@/components/practice/PretendTradeSheet';
import { ORDERS_ADDRESS } from '@/components/practice/waiting-ticket';
import { Action, EmptyState, ICON, KeyValueLine, Notice, PlainRow } from '@/components/ScreenKit';
import { TickerLogo } from '@/components/TickerLogo';
import type { NextOpen } from '@/lib/trading/order-rules';
import { holidayWords, marketOf, opensAt } from '@/lib/trading/open-words';
import type { WaitingLine } from '@/lib/trading/waiting-orders';

/**
 * A practice buy that waits for the market to open (practice-next-open-v3.html): the line from now to the opening, the
 * box on a buy sheet that says when it buys, and what the sheet shows once it waits. The order's own screen is
 * OpenOrder.tsx.
 */

/** Where the opening is along the line, and where "Now" is once it has passed, each with what is left to its right. */
const OPENING = '68%';
const AFTER_OPENING = '32%';
const PAST = '88%';
const AFTER_PAST = '12%';
const shares = (count: number) => `${count.toLocaleString('en-AU', { maximumFractionDigits: 6 })} ${count === 1 ? 'share' : 'shares'}`;

/** `opened`: that opening has gone and its price has not come in, so now is past it. */
export function OpenLine({ opens, opened = false }: { opens: NextOpen; opened?: boolean }) {
  const { time, zone } = opensAt(opens);
  const market = marketOf(opens);
  const words = 'absolute whitespace-nowrap text-xs leading-[16px]';
  const middle = { left: OPENING, transform: 'translateX(-50%)' };
  const dot = 'absolute top-[29px] h-[14px] w-[14px] -translate-x-1/2 rounded-full';
  return (
    <div role="img" aria-label={`The ${market} ${opened ? 'opened' : 'opens'} ${time}, ${zone}`} data-open-line className="relative h-[84px]">
      <div aria-hidden>
        <span className="absolute left-[8px] top-[35px] border-t-2 border-dashed border-ink-3" style={{ right: AFTER_OPENING }} />
        <span className="absolute right-[4px] top-[34px] h-[4px] bg-positive" style={{ left: OPENING }} />
        {opened ? <span className="absolute left-[8px] top-[34px] h-[4px] bg-blue-info" style={{ right: AFTER_PAST }} /> : null}
        <span className={`${dot} bg-blue-info`} style={{ left: opened ? PAST : 8 }} />
        <span className={`${dot} border-[3px] border-positive bg-panel`} style={{ left: OPENING }} />
        <span className={`${words} top-[3px] font-semibold text-blue-info`} style={opened ? { left: PAST, transform: 'translateX(-50%)' } : { left: 1 }}>Now</span>
        {/* Past the opening its own words end at it, so they never run into "Now". */}
        <span className={`${words} top-[3px] text-ink-2`} style={opened ? { right: AFTER_OPENING, transform: 'translateX(8px)' } : middle}>{market} {opened ? 'opened' : 'opens'}</span>
        {opened ? null : <span className={`${words} left-[2px] top-[50px] text-ink-3`}>{opens.trading ? 'Market open' : 'Market shut'}</span>}
        <span className={`${words} top-[50px] font-semibold text-ink`} style={middle}>{time}</span>
        <span className={`${words} top-[66px] text-ink-3`} style={middle}>{zone}</span>
      </div>
    </div>
  );
}

/** On a buy sheet, over the button: when it buys, and the holiday that makes it later. */
export function BuysAtOpen({ opens }: { opens: NextOpen }) {
  return (
    <section aria-label="When it buys" data-buys-at-open className="rounded-control bg-well p-[12px]">
      <p className="mb-[8px] text-body font-semibold text-ink">{holidayWords(opens) ?? 'Buys when the market next opens'}</p>
      <OpenLine opens={opens} />
    </section>
  );
}

/** One buy that waits, as a row: the company, the shares and about what they cost. */
export function WaitingRow({ symbol, company, quantity, about, second, onClick }: { symbol: string; company?: string; quantity: number; about?: string; second?: string; onClick?: () => void }) {
  return (
    <PlainRow tall chevron={Boolean(onClick)} lead={<TickerLogo symbol={symbol} companyName={company} size={20} />} name={symbol} second={second ?? company} secondStrong={Boolean(second)}
      value={shares(quantity)} valueNote={about ? `about ${about}` : undefined} onClick={onClick} />
  );
}

/** The practice account's buys that wait, one line for each opening. */
export function WaitingForOpen({ orders, money, onOpen }: { orders: readonly WaitingLine[]; money: (amount: number) => string; onOpen?: (id: string) => void }) {
  const openings = [...new Set(orders.map((order) => order.opens!.at))].sort();
  return (
    <section aria-label="Waiting for the open" data-waiting-for-open className="terminal-panel rounded-panel p-4">
      <h2 className="text-body font-[650] text-ink">Waiting for the open</h2>
      {!orders.length ? <EmptyState line="No buys are waiting" second="A practice buy waits here until the market opens." action={<Action href="/radar">Find an idea to try</Action>} /> : null}
      {openings.map((at) => {
        const these = orders.filter((order) => order.opens!.at === at);
        const opened = Date.now() >= Date.parse(at);
        return (
          <div key={at} className="[&+div]:mt-3">
            <ul>
              {these.map((order) => (
                <WaitingRow key={order.id} symbol={order.symbol} company={order.company} quantity={order.quantity} about={order.setAside === null ? undefined : money(order.setAside)}
                  second={opened ? 'No opening price yet' : undefined} onClick={onOpen ? () => onOpen(order.id) : undefined} />
              ))}
            </ul>
            <OpenLine opens={these[0]!.opens!} opened={opened} />
          </div>
        );
      })}
    </section>
  );
}

/** Its money is free again. */
export function BuyCancelled({ free }: { free?: string }) {
  return (
    <>
      <section className="terminal-panel rounded-panel"><EmptyState icon={Check} group="practice" line="Your buy was cancelled" second={free ? `${free} is free to use again.` : 'What it set aside is free to use again.'} /></section>
      <Action block href="/radar">Find an idea to try</Action>
    </>
  );
}

/** After Buy: nothing is bought yet, so it says what waits, until when and what is set aside, and it can be cancelled. */
export function Waits({ id, opens, symbol, company, quantity, about, reasonKept = false, account }: {
  id: string; opens: NextOpen; symbol: string; company?: string; quantity: number;
  /** About what it costs, in the account's money. Left out when the sheet no longer has it. */
  about?: string; reasonKept?: boolean;
  /** The way to the practice account. */
  account: ReactNode;
}) {
  const [step, setStep] = useState<'waiting' | 'cancelling' | 'cancelled'>('waiting');
  const [trouble, setTrouble] = useState('');
  const cancel = async () => {
    setTrouble('');
    setStep('cancelling');
    const reply = await post<{ ok: true }>({ action: 'cancel', id }, ORDERS_ADDRESS);
    if (reply?.answer.ok) return setStep('cancelled');
    setStep('waiting');
    setTrouble((reply?.answer as Refused | undefined)?.reason ?? 'Lyra did not get an answer, so look at your practice account to see if it was cancelled.');
  };
  if (step === 'cancelled') return <div role="status" className="space-y-3"><BuyCancelled free={about} /></div>;
  return (
    <>
      <p role="status" className="flex items-center gap-[8px] text-body font-semibold text-ink"><Clock aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="shrink-0 text-blue-info" />Waiting for the open</p>
      <ul><WaitingRow symbol={symbol} company={company} quantity={quantity} about={about} /></ul>
      <div className="rounded-control bg-well p-[12px]"><OpenLine opens={opens} /></div>
      {about ? <div className="text-[16px] leading-6"><KeyValueLine label="Set aside" value={about} /></div> : null}
      {reasonKept ? <p className="text-xs text-ink-3">Your reason is kept with it.</p> : null}
      {trouble ? <Notice kind="caution" headline={trouble} /> : null}
      {account}
      <Action block quiet disabled={step === 'cancelling'} onClick={() => void cancel()}>{step === 'cancelling' ? 'Cancelling...' : 'Cancel this buy'}</Action>
    </>
  );
}
