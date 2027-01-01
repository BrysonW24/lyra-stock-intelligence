'use client';

import { useState } from 'react';
import { KindRow, OrderLine, WaitBar, yourPrice } from '@/components/practice/OrderPictures';
import { levelOf } from '@/components/practice/level';
import type { Reasoning } from '@/components/practice/OrderReason';
import { breakBeforeDay, NAME_WHOLE, rateWords, sharesWords } from '@/components/practice/PretendTradeSheet';
import { ReasonQuestions, ReasonRow } from '@/components/practice/ReasonQuestions';
import { OfferLoading, OfferStopped, usePlacing, type OfferRead, type PlacingProps } from '@/components/practice/waiting-ticket';
import { Action, ListCard, Notice, TextAction, TickerRow } from '@/components/ScreenKit';
import { Segmented, TextField } from '@/components/ScreenKitForms';
import { dayInWords } from '@/lib/local-day';
import { orderPriceWords } from '@/lib/mark-price';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import { reasonGiven, type ReasonGiven } from '@/lib/trading/paper-reasons';
import type { PracticeLimitOffer } from '@/lib/trading/practice-orders';
import { limitWrong, setAsideFor, sharesAtLimit } from '@/lib/trading/waiting-orders';

/**
 * The limit ticket (practice-account-orders-v3.html, W1): how much, the most to pay for a share, the days before it with
 * that price across them, how long it waits, and what is set aside. Nothing is bought here. The server checks all of it
 * again when it is placed, and the order's id is this ticket's own, so the same order sent twice is placed once.
 */
export function LimitTicket({ read, again, start, onKind, onCompany, onPlaced, onClose, placing, setPlacing, reasoning }: PlacingProps & {
  read: OfferRead<PracticeLimitOffer>;
  /** The price already typed in, for an order placed again. */
  start?: number;
  onKind: () => void;
  onCompany: () => void;
  onClose: () => void;
  reasoning: Reasoning;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [typed, setTyped] = useState(start ? (start >= 1 ? start.toFixed(2) : String(start)) : '');
  const { trouble, setTrouble, sent, signIn, place } = usePlacing<{ shares: number; limit: number; reason?: ReasonGiven }>({ placing, setPlacing, again, onPlaced });

  if (read.at === 'reading') return <OfferLoading line="Reading the price and your practice cash..." />;
  if (read.at === 'stopped' || signIn) {
    return <OfferStopped refused={read.at === 'stopped' ? read.refused : null} signIn={signIn} nothing="Nothing was bought and no new order was placed." again={again} onKind={onKind} onClose={onClose} />;
  }

  const { offer } = read;
  const given = offer.asksReason ? reasonGiven(reasoning.draft, false) : null;
  if (offer.asksReason && reasoning.asking) {
    return <ReasonQuestions draft={reasoning.draft} stop={null} from={null} days={[]} onChange={reasoning.setDraft} onDone={reasoning.leave} />;
  }
  const { account, currency, money, price } = offer;
  const locked = placing || sent !== null;
  const amount = offer.amounts.find((one) => one === picked) ?? offer.amounts[Math.min(1, offer.amounts.length - 1)];
  const limit = levelOf(typed);
  const wrong = limit === null ? null : limitWrong(limit, price);
  const good = limit !== null && !wrong;
  const shares = good && amount ? sharesAtLimit(amount, limit, money) : 0;
  const enough = good && shares === 0 ? offer.amounts.find((one) => sharesAtLimit(one, limit, money) > 0) : undefined;
  const whole = (value: number) => wholeMoneyNamed(value, account);
  const ends = dayInWords(offer.endsOn);

  return (
    <>
      <div className={NAME_WHOLE}>
        <ListCard label="The company">
          <TickerRow symbol={offer.symbol} company={offer.company} value={moneyNamed(price, currency)} sub={breakBeforeDay(offer.move.text)} subTone={offer.move.tone} />
        </ListCard>
      </div>
      {locked ? null : <TextAction label="Change company" onClick={onCompany} />}
      <ListCard label="The kind of order"><KindRow kind="limit" picked disabled={locked} onClick={onKind} /></ListCard>
      {amount === undefined ? (
        <>
          <Notice kind="caution" headline={`You have ${moneyNamed(offer.cash, account)} of practice cash free.`} lines={[`That is less than ${whole(offer.smallest)}, the smallest amount here, so no order can be placed.`]} />
          <Action block quiet onClick={onClose}>Back to your practice account</Action>
        </>
      ) : (
        <>
          <fieldset disabled={locked} className="space-y-3">
            <div>
              <p className="mb-1 text-sub font-medium text-ink">How much pretend money</p>
              <Segmented label="How much pretend money" value={String(amount)} onChange={(value) => { if (!locked) setPicked(Number(value)); }} options={offer.amounts.map((one) => ({ value: String(one), label: whole(one) }))} />
            </div>
            <TextField label={`Most you will pay for a share (${currency === 'AUD' ? 'A$' : 'US$'})`} inputMode="decimal" value={typed} onChange={(value) => { setTyped(value); setTrouble(null); }} error={wrong ?? undefined} input={{ autoComplete: 'off' }} />
          </fieldset>
          <section aria-label="Your price against the last three months" className="terminal-panel space-y-2 rounded-panel p-4">
            <OrderLine points={offer.line.map(({ day, close }) => ({ day, price: close }))} own={good ? [yourPrice(limit)] : []} currency={currency} what="Closing prices" />
            <p className="text-xs text-ink-3">{orderPriceWords(offer.from)}</p>
            {offer.rate ? <p className="text-xs text-ink-3">{rateWords(offer, offer.rate.rate)}, Yahoo Finance&apos;s rate for {dayInWords(offer.rate.day)}</p> : null}
          </section>
          <section aria-label="How long it waits" className="terminal-panel space-y-3 rounded-panel p-4">
            <WaitBar firstDay={offer.firstDay} endsOn={offer.endsOn} />
            {shares > 0 && limit !== null ? (
              <p data-set-aside className="text-sub font-semibold text-ink">{whole(setAsideFor(shares, limit, money))} is set aside for {sharesWords(shares)}.</p>
            ) : null}
            <p className="text-sub text-ink-2">If it has not bought by {ends}, the order ends and the money comes back.</p>
          </section>
          {offer.asksReason ? <ReasonRow given={given} onOpen={locked ? undefined : reasoning.ask} cameBack={reasoning.cameBack} /> : null}
          {good && shares === 0 ? <Notice kind="caution" headline={`One share could cost ${moneyNamed(setAsideFor(1, limit, money), account)}.`} lines={[`That is more than ${whole(amount)}, so this buys nothing.`]} /> : null}
          {trouble ? <Notice kind="caution" headline={trouble.headline} lines={sent?.reason ? ['Your words are still here.', 'The same order is only placed once.'] : trouble.lines} /> : null}
          {sent || (good && shares > 0) ? <Action block disabled={placing} onClick={() => void place('place', offer.symbol, good && shares ? { shares, limit, ...(given ? { reason: given } : {}) } : null)}>{placing ? 'Placing...' : sent ? 'Place the same order again' : 'Place the pretend order'}</Action>
            : enough ? <Action block onClick={() => setPicked(enough)}>Use {whole(enough)} instead</Action>
            : <Action block quiet disabled>{wrong ? 'Fix your price first' : limit === null ? 'Enter your price first' : 'Enter a lower price'}</Action>}
        </>
      )}
    </>
  );
}
