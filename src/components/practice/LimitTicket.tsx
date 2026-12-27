'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CURRENCY_SETUP_HREF } from '@/components/CurrencyNotSet';
import { LoadingBar } from '@/components/LoadingBars';
import { KindRow, OrderLine, WaitBar } from '@/components/practice/OrderPictures';
import { levelOf } from '@/components/practice/level';
import { breakBeforeDay, NAME_WHOLE, post, rateWords, sharesWords, type Refused } from '@/components/practice/PretendTradeSheet';
import { Action, ListCard, Notice, TextAction, TickerRow } from '@/components/ScreenKit';
import { Segmented, TextField } from '@/components/ScreenKitForms';
import { dayInWords } from '@/lib/local-day';
import { orderPriceWords } from '@/lib/mark-price';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import type { Placed, PracticeLimitOffer } from '@/lib/trading/practice-orders';
import { limitWrong, setAsideFor, sharesAtLimit } from '@/lib/trading/waiting-orders';

export const ORDERS_ADDRESS = '/api/trading/practice-orders';

type Read = { at: 'reading' } | { at: 'stopped'; refused: Refused | null } | { at: 'ready'; offer: PracticeLimitOffer };

/** The price, the cash and the days a limit buy works from. Read once for a company, and again when it is asked for. */
export function useLimitOffer(symbol: string): { read: Read; again: () => Promise<void> } {
  const [read, setRead] = useState<Read>({ at: 'reading' });
  const turn = useRef(0);
  const again = useCallback(async () => {
    const mine = ++turn.current;
    const reply = await post<PracticeLimitOffer>({ action: 'offer', symbol }, ORDERS_ADDRESS);
    if (mine !== turn.current) return;
    if (reply?.answer.ok) return setRead({ at: 'ready', offer: reply.answer });
    const refused = reply?.answer as Refused | undefined;
    setRead({ at: 'stopped', refused: refused?.reason && reply?.status !== 500 ? refused : null });
  }, [symbol]);
  useEffect(() => {
    setRead({ at: 'reading' });
    void again();
    return () => void (turn.current += 1);
  }, [again]);
  return { read, again };
}

/**
 * The limit ticket (practice-account-orders-v3.html, W1): how much, the most to pay for a share, the days before it with
 * that price across them, how long it waits, and what is set aside. Nothing is bought here. The server checks all of it
 * again when it is placed, and the order's id is this ticket's own, so the same order sent twice is placed once.
 */
export function LimitTicket({ read, again, start, onKind, onCompany, onPlaced, onClose, placing, setPlacing }: {
  read: Read;
  again: () => Promise<void>;
  /** The price already typed in, for an order placed again. */
  start?: number;
  onKind: () => void;
  onCompany: () => void;
  onPlaced: (id: string) => void;
  onClose: () => void;
  placing: boolean;
  setPlacing: (on: boolean) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [typed, setTyped] = useState(start ? (start >= 1 ? start.toFixed(2) : String(start)) : '');
  /** What the last press came to, when nothing is known to be placed. `sent`: no answer came, so only the same order may be sent again. */
  const [trouble, setTrouble] = useState<{ headline: string; lines?: string[] } | null>(null);
  const [sent, setSent] = useState<{ shares: number; limit: number } | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [id] = useState(() => crypto.randomUUID());
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  if (read.at === 'reading') {
    return (
      <div aria-busy="true" className="space-y-3">
        <LoadingBar className="h-[72px] w-full" />
        <LoadingBar className="h-[52px] w-full" />
        <LoadingBar className="h-[120px] w-full" />
        <p role="status" className="text-center text-sub text-ink-3">Reading the price and your practice cash...</p>
      </div>
    );
  }
  if (read.at === 'stopped' || signIn) {
    const refused = read.at === 'stopped' ? read.refused : null;
    const asks = signIn || refused?.signIn;
    return (
      <>
        <Notice kind={asks || refused ? 'caution' : 'trouble'} headline={signIn ? 'Sign in to keep a pretend order.' : refused?.reason ?? 'Lyra could not read a price just now.'}
          lines={asks || refused?.needsCurrency || refused?.wait ? undefined : ['Nothing was bought and no new order was placed.']} />
        {asks ? <Action block href="/auth/login">Sign in</Action>
          : refused?.needsCurrency ? <Action block href={CURRENCY_SETUP_HREF}>Set your currency</Action>
          : refused?.wait ? <Action block quiet onClick={onClose}>Back to your practice account</Action>
          : <Action block quiet onClick={() => void again()}>Try again</Action>}
        {asks || refused?.needsCurrency ? null : <TextAction label="Change the kind of order" onClick={onKind} />}
      </>
    );
  }

  const { offer } = read;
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

  const place = async () => {
    const order = sent ?? (good && shares ? { shares, limit } : null);
    if (!order || placing) return;
    setPlacing(true);
    setTrouble(null);
    const reply = await post<Extract<Placed, { ok: true }>>({ action: 'place', id, symbol: offer.symbol, ...order }, ORDERS_ADDRESS);
    if (!here.current) return;
    setPlacing(false);
    if (reply?.answer.ok) return onPlaced(id);
    const refused = reply?.answer as (Refused & Partial<Extract<Placed, { ok: false }>>) | undefined;
    if (!refused?.reason || reply!.status >= 500 || refused.unsure) {
      // It may be placed with its answer lost. The same order again finds it, and a changed one could be a second order.
      setSent(order);
      return setTrouble({ headline: 'Lyra did not get an answer.', lines: ['Press it again: the order is never placed twice.'] });
    }
    setSent(null);
    if (refused.signIn) return setSignIn(true);
    setTrouble({ headline: refused.reason, lines: refused.lines });
    // The price has moved, or the cash has: the same ticket with today's figures, to look at again.
    if (refused.checkAgain) await again();
  };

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
            <OrderLine points={offer.line.map(({ day, close }) => ({ day, price: close }))} limit={good ? limit : null} currency={currency} what="Closing prices" />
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
          {good && shares === 0 ? <Notice kind="caution" headline={`One share could cost ${moneyNamed(setAsideFor(1, limit, money), account)}.`} lines={[`That is more than ${whole(amount)}, so this buys nothing.`]} /> : null}
          {trouble ? <Notice kind="caution" headline={trouble.headline} lines={trouble.lines} /> : null}
          {sent || (good && shares > 0) ? <Action block disabled={placing} onClick={() => void place()}>{placing ? 'Placing...' : sent ? 'Place the same order again' : 'Place the pretend order'}</Action>
            : enough ? <Action block onClick={() => setPicked(enough)}>Use {whole(enough)} instead</Action>
            : <Action block quiet disabled>{wrong ? 'Fix your price first' : limit === null ? 'Enter your price first' : 'Enter a lower price'}</Action>}
        </>
      )}
    </>
  );
}
