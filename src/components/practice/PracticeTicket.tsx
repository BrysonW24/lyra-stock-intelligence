'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CURRENCY_SETUP_HREF, CurrencyNotSet } from '@/components/CurrencyNotSet';
import { LoadingBar } from '@/components/LoadingBars';
import { ANSWER_LIMIT_MS, Bought, breakBeforeDay, NAME_WHOLE, percentWords, post, rateWords, sharesWords, TooDear, saysHowItEnded, whatBecameOf, WhatCouldGoWrong, type Refused } from '@/components/practice/PretendTradeSheet';
import { forgetBuy, keepBuy, unansweredBuy, untilSettled } from '@/components/practice/unanswered-buy';
import { BuysAtOpen } from '@/components/practice/OpenBuy';
import { LimitTicket } from '@/components/practice/LimitTicket';
import { useReasoning, type Reasoning } from '@/components/practice/OrderReason';
import { KindRow, type OrderKind } from '@/components/practice/OrderPictures';
import { ReasonQuestions, ReasonRow } from '@/components/practice/ReasonQuestions';
import { Selling, type HeldShares, type SaleStart } from '@/components/practice/SellTicket';
import { ShortTicket } from '@/components/practice/ShortTicket';
import { useOffer } from '@/components/practice/waiting-ticket';
import { Action, KeyValueRow, ListCard, Notice, PlainRow, Tag, TextAction, TickerRow } from '@/components/ScreenKit';
import { PageHeader, Segmented, TextField } from '@/components/ScreenKitForms';
import { TickerLogo } from '@/components/TickerLogo';
import { dayInWords } from '@/lib/local-day';
import { orderPriceWords } from '@/lib/mark-price';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import { PAPER_BOT_MAX_SHARES } from '@/lib/trading/paper-bot-link';
import { reasonGiven, type ReasonGiven } from '@/lib/trading/paper-reasons';
import type { PaperTryChecks, PaperTryFill, PaperTryOffer, PaperTrySize } from '@/lib/trading/paper-try';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import type { PracticeLimitOffer } from '@/lib/trading/practice-orders';
import type { UniverseTicker } from '@/lib/universe';
import { useUniverseSearch } from '@/lib/use-universe-search';

/**
 * "Practice trade", opened by "Propose a practice trade" on the practice account (practice-account-orders-v3.html,
 * frames 2, 4, 17 and 18): pick a company, pick how it should buy, pick an amount. Market buys at the next open,
 * through the same address as "Try it with pretend money"; Limit waits for the reader's own price (LimitTicket). No
 * model is asked and no real order can be placed, and the trade is kept as the reader's own idea. Selling is the other
 * side of the switch (SellTicket), and a short is the third (ShortTicket), once the database can keep one.
 *
 * Every figure is the server's. The browser sends back the order it was given and the most it may cost, so a price
 * that has gone up since is asked about again and never spent.
 */

const NOTHING = 'Nothing was bought and no new order was placed.';

interface Said {
  headline: string;
  lines?: string[];
}
type Step =
  | { at: 'reading' }
  /** A buy of this company sent from here before has no end the reader was told of, so that is found out first. */
  | { at: 'settling' }
  /** `unread`: no answer of Lyra's own came back. `wait`: trying again now cannot help. */
  | { at: 'stopped'; said: Said; unread?: boolean; signIn?: boolean; needsCurrency?: boolean; wait?: boolean }
  | { at: 'ready'; offer: PaperTryOffer }
  | { at: 'done'; shares: number; symbol: string; checks?: PaperTryChecks | null };

const NoRealMoney = () => <p className="text-center text-xs text-ink-3">No real money and no real order.</p>;

/** An order placed again: a buy, or a sale. */
export type TicketStart = { symbol: string; limit: number; market?: undefined; sells?: undefined } | { symbol: string; /** At the market, with the amount picked again. */ market: true; limit?: undefined; sells?: undefined } | SaleStart;

export function PracticeTicket({ onClose, onExample, onPlaced, onShorted, start, held, signedOut = false, needsCurrency = false }: {
  /** Back to the practice account, which reads itself again: a trade may have been bought. */
  onClose: () => void;
  /** The tour's example trade, for someone with no account to keep one in. */
  onExample: () => void;
  /** An order was placed and waits: its own screen is next. */
  onPlaced: (id: string) => void;
  /** A pretend short was opened: its own screen is next. Left out while one can't be kept, and then none is offered. */
  onShorted?: (id: string) => void;
  /** An order placed again: its company and prices are typed in, and nothing is placed until it is pressed. */
  start?: TicketStart;
  /** The pretend shares that can be sold. Undefined while the account is read. */
  held?: readonly HeldShares[];
  /** A pretend trade is kept in an account, so without one there is nothing to buy into. */
  signedOut?: boolean;
  /** The practice account is kept in the reader's own currency, and they have not saved one. */
  needsCurrency?: boolean;
}) {
  const [side, setSide] = useState<'buy' | 'sell' | 'short'>(start?.sells ? 'sell' : 'buy');
  const again = start && !start.sells ? start : undefined;
  const [company, setCompany] = useState<{ symbol: string; name?: string } | null>(again ? { symbol: again.symbol } : null);
  const [buying, setBuying] = useState(false);
  const reasoning = useReasoning();
  const body = useRef<HTMLDivElement>(null);
  // What was pressed has gone from the screen, so a keyboard and a screen reader go to what took its place.
  const focus = () => body.current?.focus();
  const go = (to: { symbol: string; name?: string } | null) => {
    setCompany(to);
    // The words are about one company, so they do not follow the reader to another.
    reasoning.clear();
    focus();
  };
  const { asking } = reasoning;

  return (
    <div className="space-y-3">
      {/* Leaving while it buys would hide whether it did. */}
      <PageHeader title={asking ? 'Your reason' : 'Practice trade'} onBack={() => { if (asking) reasoning.leave(); else if (!buying) onClose(); }} />
      {asking ? null : <div><Tag>Pretend money</Tag></div>}
      {signedOut || needsCurrency || asking ? null : (
        <Segmented label={onShorted ? 'Buying, selling or shorting' : 'Buying or selling'} value={side} onChange={(to) => { if (!buying) setSide(to); }}
          options={[{ value: 'buy', label: 'Buying' }, { value: 'sell', label: 'Selling' }, ...(onShorted ? [{ value: 'short' as const, label: 'Shorting' }] : [])]} />
      )}
      <div ref={body} tabIndex={-1} className="space-y-3 outline-none">
        {signedOut ? (
          <>
            <Notice kind="caution" headline="Sign in to keep a pretend trade." />
            <Action block href="/auth/login">Sign in</Action>
            <Action block quiet onClick={onExample}>See an example trade</Action>
          </>
        ) : needsCurrency ? (
          <CurrencyNotSet leftOut="Your practice account is kept in your own currency, so set it first." />
        ) : side === 'sell' ? (
          <Selling held={held} start={start?.sells ? start : undefined} busy={buying} setBusy={setBuying} onBuy={() => { setSide('buy'); go(null); }} onMoved={focus} onPlaced={onPlaced} onClose={onClose} />
        ) : side === 'short' && onShorted && company ? (
          <ShortTicket key={`short-${company.symbol}`} symbol={company.symbol} busy={buying} setBusy={setBuying} onCompany={() => go(null)} onOpened={onShorted} onClose={onClose} />
        ) : company ? (
          <Chosen key={company.symbol} {...company} start={again?.symbol === company.symbol ? again.limit : undefined} market={again?.symbol === company.symbol && again.market} buying={buying} setBuying={setBuying} onChange={() => go(null)} onKindPicked={focus} onPlaced={onPlaced} onClose={onClose} reasoning={{ ...reasoning, ask: () => { reasoning.ask(); focus(); } }} />
        ) : (
          <PickCompany onPick={go} />
        )}
      </div>
      {/* The questions end on the same line. */}
      {asking ? null : <NoRealMoney />}
    </div>
  );
}

/** "Northwind Robotics", and whether Lyra scores it: only a scored company can be bought here. */
const companyWords = (stock: UniverseTicker) => (stock.scored === false ? `${stock.name}, not scored yet` : stock.name);

function PickCompany({ onPick }: { onPick: (company: { symbol: string; name: string }) => void }) {
  const [typed, setTyped] = useState('');
  const found = useUniverseSearch(typed, 6);
  const asked = typed.trim();
  const pickFirst = () => {
    const pick = found.find((stock) => stock.symbol === asked.toUpperCase()) ?? found[0];
    if (asked && pick) onPick(pick);
  };
  return (
    <>
      <TextField
        label="Which company?"
        value={typed}
        onChange={setTyped}
        placeholder="Name or ticker"
        input={{
          autoComplete: 'off',
          enterKeyHint: 'search',
          onKeyDown: (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            pickFirst();
          },
        }}
      />
      {!asked ? null : found.length ? (
        <ListCard label="Companies found">
          {found.map((stock) => (
            <PlainRow key={stock.symbol} tall chevron lead={<TickerLogo symbol={stock.symbol} companyName={stock.name} size={20} />} name={stock.symbol} second={companyWords(stock)} onClick={() => onPick(stock)} />
          ))}
        </ListCard>
      ) : (
        <p role="status" className="text-sub text-ink-3">No match yet.</p>
      )}
    </>
  );
}

/** One company, from how it should buy to the ticket for that. The price is read while the reader picks, so the limit ticket has it. */
function Chosen({ symbol, name, start, market = false, buying, setBuying, onChange, onKindPicked, onPlaced, onClose, reasoning }: {
  symbol: string; name?: string; start?: number; /** Opens on the market ticket. */ market?: boolean; buying: boolean; setBuying: (on: boolean) => void; onChange: () => void; onKindPicked: () => void; onPlaced: (id: string) => void; onClose: () => void; reasoning: Reasoning;
}) {
  const [kind, setKind] = useState<OrderKind | null>(market ? 'market' : start === undefined ? null : 'limit');
  const { read, again } = useOffer<PracticeLimitOffer>('offer', symbol);
  const pick = (to: OrderKind | null) => {
    setKind(to);
    onKindPicked();
  };
  if (kind === 'market') return <Order symbol={symbol} buying={buying} setBuying={setBuying} onChange={onChange} onKind={() => pick(null)} onPlaced={onPlaced} onClose={onClose} reasoning={reasoning} />;
  if (kind === 'limit') return <LimitTicket read={read} again={again} start={start} placing={buying} setPlacing={setBuying} onKind={() => pick(null)} onCompany={onChange} onPlaced={onPlaced} onClose={onClose} reasoning={reasoning} />;
  const offer = read.at === 'ready' ? read.offer : null;
  // A copy of Lyra with no accounts turns a waiting order away before it asks for a price, so none is said to be missing.
  const unread = read.at === 'reading' ? 'Reading...' : isSupabaseConfigured() ? 'No price read' : 'Price not read yet';
  return (
    <>
      <div className={NAME_WHOLE}>
        <ListCard label="The company">
          {/* The kinds can be picked before the price has come, and without one: each ticket says what it could not read. */}
          {offer ? <TickerRow symbol={offer.symbol} company={offer.company} value={moneyNamed(offer.price, offer.currency)} sub={breakBeforeDay(offer.move.text)} subTone={offer.move.tone} />
            : <TickerRow symbol={symbol} company={name ?? symbol} value={unread} />}
        </ListCard>
      </div>
      <TextAction label="Change company" onClick={onChange} />
      <ListCard title="How should it buy?">
        <KindRow kind="market" opens={Boolean(offer?.opens)} onClick={() => pick('market')} />
        <KindRow kind="limit" onClick={() => pick('limit')} />
      </ListCard>
      {offer ? <p className="text-xs text-ink-3">{orderPriceWords(offer.from)}</p> : null}
    </>
  );
}

function Order({ symbol, buying, setBuying, onChange, onKind, onPlaced, onClose, reasoning }: { symbol: string; buying: boolean; setBuying: (on: boolean) => void; onChange: () => void; /** Back to how it should buy. */ onKind: () => void; /** It waits for the open: its own screen is next. */ onPlaced: (id: string) => void; onClose: () => void; reasoning: Reasoning }) {
  const [step, setStep] = useState<Step>({ at: 'reading' });
  const [picked, setPicked] = useState<number | null>(null);
  /** What the last press of buy came to, when it bought nothing. `look`: it may have, so buying again is not offered. */
  const [trouble, setTrouble] = useState<{ said: Said; look?: boolean } | null>(null);
  const asked = useRef(0);
  /** The ticket is still up, so what comes back is seen. */
  const here = useRef(true);
  const done = useRef<HTMLDivElement>(null);

  const placed = useRef(onPlaced);
  placed.current = onPlaced;

  const read = useCallback(async () => {
    const turn = ++asked.current;
    const sent = unansweredBuy(symbol);
    if (sent) {
      // It may have been saved with its answer lost, so nothing new is offered until that is known.
      setStep({ at: 'settling' });
      await untilSettled(sent);
      if (turn !== asked.current) return;
      const became = await whatBecameOf(sent);
      if (turn !== asked.current) return;
      if (became.end === 'not known') return setStep({ at: 'stopped', signIn: became.signIn, said: became.said });
      if (became.end !== 'not yours') forgetBuy(symbol);
      if (became.end === 'waits') return placed.current(became.waits.id);
      if (became.end === 'bought') return setStep({ at: 'done', shares: sent.quantity, symbol });
      setStep({ at: 'reading' });
    }
    const reply = await post<PaperTryOffer>({ action: 'offer', symbol });
    if (turn !== asked.current) return;
    if (reply?.answer.ok) return setStep({ at: 'ready', offer: reply.answer });
    const refused = reply?.answer as Refused | undefined;
    // A server error's own words are about a buy that may have gone through. Nothing had been pressed yet.
    const unread = !refused?.reason || reply?.status === 500;
    setStep({
      at: 'stopped', unread, signIn: refused?.signIn, needsCurrency: refused?.needsCurrency, wait: refused?.wait,
      said: unread ? { headline: 'Lyra could not read a price just now.', lines: [NOTHING] } : { headline: refused!.reason!, lines: refused!.lines ?? (refused!.signIn || refused!.needsCurrency || refused!.wait ? undefined : [NOTHING]) },
    });
  }, [symbol]);
  useEffect(() => {
    here.current = true;
    void read();
    return () => {
      here.current = false;
      asked.current += 1;
    };
  }, [read]);
  useEffect(() => {
    if (step.at === 'done') done.current?.focus();
  }, [step.at]);

  const again = () => {
    setTrouble(null);
    setStep({ at: 'reading' });
    void read();
  };

  const buy = async (offer: PaperTryOffer, size: PaperTrySize, reason: ReasonGiven | null) => {
    if (buying || !size.token) return;
    asked.current += 1;
    setBuying(true);
    setTrouble(null);
    const order = { id: offer.id, symbol: offer.symbol, quantity: size.shares, token: size.token };
    const answer = post<Extract<PaperTryFill, { ok: true }>>({
      action: 'buy', ...order,
      // Never more than the amount picked, or the cost shown where that is higher.
      upTo: size.amount === null ? size.costOwn : Math.max(size.costOwn, size.amount / (offer.rate?.rate ?? 1)),
      idea: { cameFrom: 'own_idea' },
      ...(reason ? { reason } : {}),
    });
    // Kept until the reader has been told how it ended, so the ticket opened again never buys it a second time.
    keepBuy({ ...order, settledAt: Date.now() + ANSWER_LIMIT_MS }, answer.then(saysHowItEnded));
    const reply = await answer;
    if (!here.current) return;
    if (reply?.answer.ok) {
      forgetBuy(offer.symbol);
      if (reply.answer.waits) {
        setBuying(false);
        return onPlaced(reply.answer.waits.id);
      }
      setStep({ at: 'done', shares: reply.answer.order.quantity, symbol: reply.answer.order.symbol, checks: reply.answer.checks });
    } else if (!reply || !(reply.answer as Refused).reason) {
      // Without words of Lyra's own it may have been saved: a timeout can come after the save.
      setTrouble({ look: true, said: { headline: 'Lyra did not get an answer.', lines: ['Check your practice account before you try again.'] } });
    } else {
      const refused = reply.answer as Extract<PaperTryFill, { ok: false }> & Refused;
      const look = !saysHowItEnded(reply);
      if (!look) forgetBuy(offer.symbol);
      const said = { headline: refused.reason!, lines: refused.blocking?.map((check) => check.detail) };
      if (refused.signIn) setStep({ at: 'stopped', signIn: true, said });
      else {
        setTrouble({ said, look: look || refused.saved === 'already_filled' });
        // The price has moved, or the check is old: the same ticket with today's figures, to look at again.
        if (refused.checkAgain) await read();
      }
    }
    setBuying(false);
  };

  if (step.at === 'reading' || step.at === 'settling') {
    return (
      <div aria-busy="true" className="space-y-3">
        <LoadingBar className="h-[72px] w-full" />
        <LoadingBar className="h-[52px] w-full" />
        <LoadingBar className="h-[60px] w-full" />
        <p role="status" className="text-center text-sub text-ink-3">{step.at === 'settling' ? 'Checking what became of your last buy...' : 'Reading the price and your practice cash...'}</p>
        {step.at === 'settling' ? <p className="text-center text-xs text-ink-3">This can take half a minute.</p> : null}
      </div>
    );
  }
  if (step.at === 'stopped') {
    return (
      <>
        <Notice kind={step.unread ? 'trouble' : 'caution'} headline={step.said.headline} lines={step.said.lines} />
        {step.signIn ? <Action block href="/auth/login">Sign in</Action>
          : step.needsCurrency ? <Action block href={CURRENCY_SETUP_HREF}>Set your currency</Action>
          : step.wait ? <Action block quiet onClick={onChange}>Pick another company</Action>
          : <Action block quiet onClick={again}>Try again</Action>}
        {/* A reason of Lyra's own may still be there next time, so another company is always a way on. */}
        {step.unread || step.signIn || step.needsCurrency || step.wait ? null : <TextAction label="Change company" onClick={onChange} />}
      </>
    );
  }
  if (step.at === 'done') {
    return (
      <div ref={done} tabIndex={-1} className="space-y-3 outline-none">
        <Bought shares={step.shares} symbol={step.symbol} checks={step.checks} />
        <Action block quiet onClick={onClose}>Done</Action>
      </div>
    );
  }

  const { offer } = step;
  const { account } = offer;
  // Only a buy that waits keeps the words with it, and they are the trade's once it is bought.
  const asks = offer.opens && offer.reasonDays ? { from: offer.opens.day, days: offer.reasonDays } : null;
  const given = asks ? reasonGiven(reasoning.draft, false) : null;
  if (asks && reasoning.asking) {
    return <ReasonQuestions draft={reasoning.draft} stop={null} {...asks} onChange={reasoning.setDraft} onDone={reasoning.leave} />;
  }
  const whole = (amount: number) => wholeMoneyNamed(amount, account);
  const size = offer.sizes.find((one) => one.amount === picked) ?? offer.sizes[Math.min(1, offer.sizes.length - 1)];
  // One share costs more than the amount picked: the smallest amount that does buy one is the button.
  const enough = size?.shares === 0 ? offer.sizes.find((one) => one.shares > 0) : undefined;
  const pick = (amount: number | null) => {
    if (buying || trouble?.look) return;
    setPicked(amount);
    setTrouble(null);
  };
  return (
    <>
      <div className={NAME_WHOLE}>
        <ListCard label="The company">
          <TickerRow symbol={offer.symbol} company={offer.company} value={moneyNamed(offer.price, offer.currency)} sub={breakBeforeDay(offer.move.text)} subTone={offer.move.tone} />
        </ListCard>
      </div>
      {trouble?.look ? null : <TextAction label="Change company" onClick={onChange} disabled={buying} />}
      <WhatCouldGoWrong risk={offer.risk} />
      <ListCard label="The kind of order"><KindRow kind="market" opens={Boolean(offer.opens)} picked disabled={buying || trouble?.look} onClick={onKind} /></ListCard>
      {size ? (
        <div>
          <p className="mb-1 text-sub font-medium text-ink">How much pretend money</p>
          <Segmented label="How much pretend money" value={String(size.amount)} onChange={(amount) => pick(Number(amount))} options={offer.sizes.map(({ amount }) => ({ value: String(amount), label: whole(amount ?? 0) }))} />
          {size.accountShare === null ? null : <p data-account-share className="mt-2 text-xs text-ink-3">{offer.symbol} would be {percentWords(size.accountShare)} of your practice account.</p>}
        </div>
      ) : (
        <Notice
          kind="caution"
          headline={`You have ${moneyNamed(offer.cash, account)} of practice cash left.`}
          lines={[`That is less than ${whole(offer.smallest)}, the smallest amount here, so nothing can be bought.`]}
        />
      )}
      {!size ? null : size.shares === 0 ? <TooDear offer={offer} amount={size.amount ?? 0} whole={whole} /> : size.refused ? (
        <Notice kind="caution" headline={size.refused.headline} lines={[size.refused.line]} />
      ) : (
        <Cost offer={offer} size={size} />
      )}
      {offer.opens && size?.shares && !size.refused ? (
        <>
          <BuysAtOpen opens={offer.opens} />
          <p className="text-xs text-ink-3">The open can cost more or less.</p>
        </>
      ) : null}
      <PriceFrom offer={offer} />
      {asks && size?.shares && !size.refused ? <ReasonRow given={given} onOpen={buying || trouble?.look ? undefined : reasoning.ask} cameBack={reasoning.cameBack} /> : null}
      {trouble ? <Notice kind="caution" headline={trouble.said.headline} lines={trouble.said.lines} /> : null}
      {trouble?.look || !size || (size.shares === 0 && !enough) || size.refused ? (
        <Action block quiet onClick={onClose}>Back to your practice account</Action>
      ) : enough ? (
        <Action block onClick={() => pick(enough.amount)}>Use {whole(enough.amount ?? 0)} instead</Action>
      ) : (
        <Action block disabled={buying} onClick={() => void buy(offer, size, given)}>
          {buying ? (offer.opens ? 'Placing...' : 'Buying...') : `Buy ${size.shares.toLocaleString('en-AU')} ${offer.opens ? 'at the open' : 'with pretend money'}`}
        </Action>
      )}
    </>
  );
}

/** What the amount buys and all it costs, to the cent, in the account's own money. */
function Cost({ offer, size }: { offer: PaperTryOffer; size: PaperTrySize }) {
  const costs = size.currencyCost === null ? 'With the fee, currency cost not counted' : size.currencyCost ? 'With the fee and currency cost' : 'With the fee';
  return (
    <div className="[&_[data-key-value]>b]:shrink-0 [&_[data-key-value]>b]:whitespace-nowrap">
      <ListCard label="What it costs">
        <KeyValueRow label={offer.opens ? `${sharesWords(size.shares)}, about` : `Buys ${sharesWords(size.shares)}`} second={costs} value={moneyNamed(size.cost, offer.account)} />
        {size.mostShares ? <KeyValueRow label="Most shares in one trade" value={PAPER_BOT_MAX_SHARES.toLocaleString('en-AU')} /> : null}
      </ListCard>
    </div>
  );
}

/** Whose price it is and from which day, and the rate where money is changed. */
function PriceFrom({ offer }: { offer: PaperTryOffer }): ReactNode {
  return (
    <div data-price-from className="text-xs text-ink-3">
      <p>{offer.from ? orderPriceWords(offer.from) : `Prices: ${offer.priceFrom}`}</p>
      {offer.rate ? <p>{rateWords(offer, offer.rate.rate)}, Yahoo Finance&apos;s rate for {dayInWords(offer.rate.day)}</p> : null}
    </div>
  );
}
