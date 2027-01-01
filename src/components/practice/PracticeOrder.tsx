'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingBar } from '@/components/LoadingBars';
import { OrderBars, OrderLine, WaitBar, yourPrice } from '@/components/practice/OrderPictures';
import { post, RESULTS, type Refused } from '@/components/practice/PretendTradeSheet';
import type { TicketStart } from '@/components/practice/PracticeTicket';
import { BesideReason, reasonCard } from '@/components/practice/OrderReason';
import { OpenOrder, openSub } from '@/components/practice/OpenOrder';
import { BAR_WORDS, SaleOrder, saleSub, saleTitle, Says } from '@/components/practice/SaleOrder';
import { ORDERS_ADDRESS } from '@/components/practice/waiting-ticket';
import { Action, HeadlineFigure, Notice, Tag } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { priceWords } from '@/components/tickers/candles';
import { dayInWords } from '@/lib/local-day';
import { wholeMoneyNamed } from '@/lib/money-named';
import { TickerLogo } from '@/components/TickerLogo';
import type { PracticeOpenView, PracticeOrderView, PracticeSaleView } from '@/lib/trading/practice-orders';

type AnyOrder = PracticeOrderView | PracticeSaleView | PracticeOpenView;
type Step = { at: 'reading' } | { at: 'stopped'; reason: string; signIn?: boolean; gone?: boolean } | { at: 'ready'; order: AnyOrder };

/**
 * One order's own screen (practice-account-orders-v3.html, frames 4 and 8 and W4 to W8): a limit buy still waiting,
 * bought, ended, not checked, or cancelled. A sale's is SaleOrder, and a buy that waits for the open is OpenOrder. Everything on it is worked out from finished days, so it reads the same whenever it
 * is opened, and nothing here is a live price.
 */
export function PracticeOrder({ id, onClose, onAgain }: { id: string; onClose: () => void; /** The ticket with this company and its prices typed in. It places nothing. */ onAgain: (start: TicketStart) => void }) {
  const [step, setStep] = useState<Step>({ at: 'reading' });
  const [cancelling, setCancelling] = useState(false);
  const [trouble, setTrouble] = useState('');
  const turn = useRef(0);
  const body = useRef<HTMLDivElement>(null);

  const ask = useCallback(async (action: 'view' | 'cancel') => {
    const mine = ++turn.current;
    const reply = await post<{ ok: true; order: AnyOrder }>({ action, id }, ORDERS_ADDRESS);
    if (mine !== turn.current) return;
    setCancelling(false);
    if (reply?.answer.ok) return setStep({ at: 'ready', order: reply.answer.order });
    const refused = reply?.answer as (Refused & { gone?: boolean }) | undefined;
    // The order stays on the screen when it could not be cancelled: it is still as it was read.
    if (action === 'cancel' && !refused?.signIn && !refused?.gone) return setTrouble(refused?.reason ?? 'Lyra did not get an answer, so open this order again to see if it was cancelled.');
    setStep({ at: 'stopped', reason: refused?.reason ?? 'Lyra could not read this order just now, so try again.', signIn: refused?.signIn, gone: refused?.gone });
  }, [id]);
  useEffect(() => {
    void ask('view');
    return () => void (turn.current += 1);
  }, [ask]);

  const again = () => {
    setTrouble('');
    setStep({ at: 'reading' });
    void ask('view');
  };
  const cancel = () => {
    setTrouble('');
    setCancelling(true);
    void ask('cancel').then(() => body.current?.focus());
  };

  const order = step.at === 'ready' ? step.order : null;
  const share = (value: number) => priceWords(value, order?.currency ?? 'unknown');
  return (
    <div className="space-y-3">
      <PageHeader title={!order ? 'Pretend order' : order.opens ? 'Practice trade' : order.sells ? saleTitle(order) : `${order.symbol} limit order`} mark={order?.opens ? <TickerLogo symbol={order.symbol} companyName={order.company ?? undefined} size={36} /> : undefined} sub={!order ? undefined : order.opens ? openSub(order) : order.sells ? saleSub(order, share) : `Buy ${order.quantity.toLocaleString('en-AU')} at ${share(order.limit)} or less`} onBack={onClose} />
      <div><Tag>Pretend money</Tag></div>
      <div ref={body} tabIndex={-1} className="space-y-3 outline-none">
        {step.at === 'reading' ? (
          <div aria-busy="true" className="space-y-3">
            <LoadingBar className="h-[240px] w-full" />
            <LoadingBar className="h-[72px] w-full" />
            <p role="status" className="text-center text-sub text-ink-3">Reading the order and its prices...</p>
          </div>
        ) : step.at === 'stopped' ? (
          <>
            <Notice kind={step.signIn || step.gone ? 'caution' : 'trouble'} headline={step.reason} />
            {step.signIn ? <Action block href="/auth/login">Sign in</Action> : step.gone ? null : <Action block quiet onClick={again}>Try again</Action>}
            <Action block quiet onClick={onClose}>See your practice account</Action>
          </>
        ) : step.order.opens ? (
          <OpenOrder order={step.order} share={share} cancelling={cancelling} trouble={trouble} onCancel={cancel} onRetry={again} onClose={onClose} onFewer={() => onAgain({ symbol: step.order.symbol, market: true })} />
        ) : step.order.sells ? (
          <SaleOrder order={step.order} share={share} cancelling={cancelling} trouble={trouble} onCancel={cancel} onRetry={again} onClose={onClose} onAgain={onAgain} />
        ) : (
          <Ready order={step.order} share={share} cancelling={cancelling} trouble={trouble} onCancel={cancel} onRetry={again} onClose={onClose} onAgain={onAgain} />
        )}
      </div>
      <p className="text-center text-xs text-ink-3">No real money and no real order.</p>
    </div>
  );
}

function Ready({ order, share, cancelling, trouble, onCancel, onRetry, onClose, onAgain }: {
  order: PracticeOrderView; share: (value: number) => string; cancelling: boolean; trouble: string; onCancel: () => void; onRetry: () => void; onClose: () => void; onAgain: (start: TicketStart) => void;
}) {
  const { outcome, bars, limit, firstDay, endsOn, today } = order;
  const kept = order.setAside ? wholeMoneyNamed(order.setAside.amount, order.setAside.currency) : null;
  const back = kept ? `${kept} is back in your practice cash.` : 'What it set aside is back in your practice cash.';
  const last = bars[bars.length - 1];
  const account = <Action block quiet onClick={onClose}>See your practice account</Action>;
  const placeAgain = <Action block quiet onClick={() => onAgain({ symbol: order.symbol, limit })}>Place it again</Action>;
  const split = order.split ? <p data-split className="text-xs text-ink-3">The share has split since you placed this, so the shares and your price are in today&apos;s shares.</p> : null;
  const wait = (ended = false) => (
    <section aria-label="How long it waits" className="terminal-panel space-y-3 rounded-panel p-4">
      <h2 className="text-body font-[650] text-ink">{ended ? 'How long it waited' : 'How long it waits'}</h2>
      <WaitBar firstDay={firstDay} endsOn={endsOn} now={today} ended={ended} />
    </section>
  );
  const cancel = (
    <>
      {trouble ? <Notice kind="caution" headline={trouble} /> : null}
      <Action block quiet disabled={cancelling} onClick={onCancel}>{cancelling ? 'Cancelling...' : 'Cancel the pretend order'}</Action>
      <p className="text-center text-xs text-ink-3">{kept ?? 'What it set aside'} of practice cash comes back if you cancel.</p>
    </>
  );
  const pictured = (bought?: number) => (
    <>
      <OrderBars bars={bars} own={[yourPrice(limit)]} firstDay={firstDay} traded={bought === undefined ? undefined : { price: bought, word: 'Bought' }} />
      {bars.some((bar) => bar.range) ? <Says small lines={BAR_WORDS} /> : null}
    </>
  );
  const card = 'terminal-panel space-y-3 rounded-panel p-4';
  const reason = reasonCard(order.reason);
  const reasonOver = reasonCard(order.reason, true);

  if (outcome.state === 'waiting') {
    const over = last ? last.close - limit : 0;
    const gap = over > 0 ? `${share(over)} above your price` : over < 0 ? `${share(-over)} below your price` : 'At your price';
    return (
      <BesideReason card={reason} main={<>
        <section className={card}>
          <HeadlineFigure label="Still waiting" value={last ? share(last.close) : 'No price read yet'} sub={last ? gap : undefined} note={last ? `Yahoo Finance, ${dayInWords(last.day)} close` : undefined} />
          {/* The last close can be under the limit before a day that counts has come. */}
          {over <= 0 && today <= firstDay ? <p className="text-sub text-ink-2">The first day it can buy is {dayInWords(firstDay)}.</p> : null}
          {pictured()}
          {split}
        </section>
        {wait()}
      </>}>
        {cancel}
      </BesideReason>
    );
  }
  if (outcome.state === 'not_checked') {
    const { what } = outcome;
    return (
      <>
        <Notice kind="caution" headline="Your order is not being checked." lines={what === 'splits' ? ['Lyra could not read whether the share has split.', 'It waits as it was until Lyra can.']
          : what === 'prices' ? ['Lyra could not read its prices just now.', 'It waits as it was until Lyra can.']
          : [`No prices for ${dayInWords(what.day)}.`, 'The share may be paused, or Lyra could not read them.', 'Later days wait until it can.']} />
        <Action block onClick={onRetry}>Try again</Action>
        <BesideReason card={reason} main={<>
          {last ? <section className={card}>{pictured()}<p className="text-xs text-ink-3">Last prices: Yahoo Finance, {dayInWords(last.day)}.</p>{split}</section> : null}
          {wait()}
        </>}>
          {cancel}
        </BesideReason>
      </>
    );
  }
  if (outcome.state === 'saving') {
    return (
      <>
        <Notice kind="caution" headline={`Your price was reached on ${dayInWords(outcome.on)}.`} lines={['Lyra could not save the pretend trade just now, and tries again each time you open your practice account.']} />
        <Action block onClick={onRetry}>Try again</Action>
        <BesideReason card={reason} main={<section className={card}>{pictured()}{split}</section>} />
      </>
    );
  }
  if (outcome.state === 'filled') {
    const reached = outcome.open ? 'The day opened under your price.' : 'Your price was reached.';
    return (
      <BesideReason card={reason} main={
        <section className={card}>
          <HeadlineFigure label={`Bought ${dayInWords(outcome.on)}`} value={share(outcome.price)} unit="a share" note={`${wholeMoneyNamed(outcome.paid, order.currency ?? 'unknown')} in all, with ${order.setAside && order.setAside.currency !== order.currency ? 'the fee and currency cost' : 'the fee'}`} />
          {pictured(outcome.price)}
          <Says bold={reached} lines={[outcome.low === null ? null : `The day's low was ${share(outcome.low)}.`, 'A real order can still miss.']} />
          {split}
        </section>}>
        {reason ? <Action block href={RESULTS}>See it in Track Record</Action> : null}
        {account}
        <p className="text-center text-xs text-ink-3">Worked out after the close, from Yahoo Finance prices.</p>
      </BesideReason>
    );
  }
  if (outcome.state === 'short') {
    return (
      <BesideReason card={reasonOver} main={
        <section className={card}>
          <HeadlineFigure label={`Ended ${dayInWords(outcome.on)}`} value="Nothing bought" note="Your price was reached, but your practice cash no longer covered it." />
          {pictured()}
          {split}
        </section>}>
        {placeAgain}
        {account}
      </BesideReason>
    );
  }
  if (outcome.state === 'cancelled') {
    return (
      <BesideReason card={reasonOver} main={<section className={card}><HeadlineFigure label="Cancelled" value="Nothing bought" note={back} /></section>}>
        {placeAgain}
        {account}
      </BesideReason>
    );
  }
  const lowest = outcome.lows.length ? outcome.lows.reduce((least, one) => (one.low < least.low ? one : least)) : null;
  return (
    <BesideReason card={reasonOver} main={<>
      <section className={card}>
        <HeadlineFigure label={`Ended ${dayInWords(endsOn)}`} value="Nothing bought" note={back} />
        {lowest ? (
          <>
            <OrderLine points={outcome.lows.map(({ day, low }) => ({ day, price: low }))} own={[yourPrice(limit)]} currency={order.currency ?? 'unknown'} what="Each day's lowest price" />
            <Says small lines={["Each day's lowest price.", `Yahoo Finance, to ${dayInWords(outcome.lows[outcome.lows.length - 1]!.day)}.`]} />
            {lowest.low > limit ? <Says bold={`It came within ${share(lowest.low - limit)}.`} lines={[`The lowest was ${share(lowest.low)}, on ${dayInWords(lowest.day)}.`]} /> : null}
          </>
        ) : (
          <Says lines={outcome.unreadDay ? [`No prices for ${dayInWords(outcome.unreadDay)}.`, 'Lyra stopped checking there, so it cannot say if it would have bought.'] : ['Lyra cannot read its days just now, so there is no picture.']} />
        )}
        {split}
      </section>
      {lowest ? null : wait(true)}
    </>}>
      {placeAgain}
      {account}
    </BesideReason>
  );
}
