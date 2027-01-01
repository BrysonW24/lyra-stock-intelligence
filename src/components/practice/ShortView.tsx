'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingBar } from '@/components/LoadingBars';
import { OrderBars } from '@/components/practice/OrderPictures';
import { post, type Refused } from '@/components/practice/PretendTradeSheet';
import { BAR_WORDS, Says } from '@/components/practice/SaleOrder';
import { LossPast, ShortTrack } from '@/components/practice/ShortPictures';
import { ORDERS_ADDRESS } from '@/components/practice/waiting-ticket';
import { Action, HeadlineFigure, KeyValueRow, ListCard, Notice, Tag } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { priceWords } from '@/components/tickers/candles';
import { dayInWords } from '@/lib/local-day';
import { oldPriceDayWords, orderPriceWords } from '@/lib/mark-price';
import { moneyNamed, signedMoneyNamed } from '@/lib/money-named';
import type { PracticeShortView } from '@/lib/trading/practice-shorts';

type Said = { headline: string; lines?: string[] };
type Step = { at: 'reading' } | { at: 'stopped'; reason: string; signIn?: boolean; gone?: boolean } | { at: 'ready'; short: PracticeShortView };

const CARD = 'terminal-panel space-y-3 rounded-panel p-4';
const count = (shares: number) => shares.toLocaleString('en-AU');

/**
 * One pretend short's own screen (practice-account-orders-v3-b.html, S2 to S5 and S10): what it has lost so far and the
 * price it closes itself at, then how it ended. The day it closed is worked out from finished days, so it reads the same
 * whenever it is opened.
 */
export function ShortView({ id, onClose }: { id: string; onClose: () => void }) {
  const [step, setStep] = useState<Step>({ at: 'reading' });
  const [buying, setBuying] = useState(false);
  const [trouble, setTrouble] = useState<Said | null>(null);
  const turn = useRef(0);
  const body = useRef<HTMLDivElement>(null);

  const read = useCallback(async () => {
    const mine = ++turn.current;
    const reply = await post<{ ok: true; short: PracticeShortView }>({ action: 'short_view', id }, ORDERS_ADDRESS);
    if (mine !== turn.current) return;
    if (reply?.answer.ok) return setStep({ at: 'ready', short: reply.answer.short });
    const refused = reply?.answer as (Refused & { gone?: boolean }) | undefined;
    setStep({ at: 'stopped', reason: refused?.reason ?? 'Lyra could not read this short just now, so try again.', signIn: refused?.signIn, gone: refused?.gone });
  }, [id]);
  useEffect(() => {
    void read();
    return () => void (turn.current += 1);
  }, [read]);

  const again = () => {
    setTrouble(null);
    setStep({ at: 'reading' });
    void read();
  };
  const buyBack = async (price: number) => {
    if (buying) return;
    const mine = ++turn.current;
    setBuying(true);
    setTrouble(null);
    const reply = await post<{ ok: true; short: PracticeShortView }>({ action: 'buy_back', id, price }, ORDERS_ADDRESS);
    if (mine !== turn.current) return;
    setBuying(false);
    if (reply?.answer.ok) {
      setStep({ at: 'ready', short: reply.answer.short });
      return body.current?.focus();
    }
    const refused = reply?.answer as (Refused & { gone?: boolean; checkAgain?: boolean }) | undefined;
    if (refused?.signIn || refused?.gone) return setStep({ at: 'stopped', reason: refused.reason ?? '', signIn: refused.signIn, gone: refused.gone });
    // It may be bought back with its answer lost. Pressing it again finds that out and never buys twice.
    setTrouble(refused?.reason && reply!.status < 500 ? { headline: refused.reason, lines: refused.lines } : { headline: 'Lyra did not get an answer.', lines: ['Press it again: the shares are never bought back twice.'] });
    if (refused?.checkAgain) await read();
  };

  const short = step.at === 'ready' ? step.short : null;
  return (
    <div className="space-y-3">
      <PageHeader title={short ? `${short.symbol} short` : 'Pretend short'} sub={short ? `${count(short.quantity)} ${short.quantity === 1 ? 'share' : 'shares'} sold at ${priceWords(short.soldAt, short.currency ?? 'unknown')}` : undefined} onBack={() => { if (!buying) onClose(); }} />
      <div><Tag>Pretend money</Tag></div>
      <div ref={body} tabIndex={-1} className="space-y-3 outline-none">
        {step.at === 'reading' ? (
          <div aria-busy="true" className="space-y-3">
            <LoadingBar className="h-[200px] w-full" />
            <LoadingBar className="h-[144px] w-full" />
            <p role="status" className="text-center text-sub text-ink-3">Reading the short and its prices...</p>
          </div>
        ) : step.at === 'stopped' ? (
          <>
            <Notice kind={step.signIn || step.gone ? 'caution' : 'trouble'} headline={step.reason} />
            {step.signIn ? <Action block href="/auth/login">Sign in</Action> : step.gone ? null : <Action block quiet onClick={again}>Try again</Action>}
            <Action block quiet onClick={onClose}>See your practice account</Action>
          </>
        ) : step.short.outcome.state === 'open' ? (
          <Open short={step.short} outcome={step.short.outcome} buying={buying} trouble={trouble} onBuyBack={(price) => void buyBack(price)} onRetry={again} />
        ) : (
          <Over short={step.short} outcome={step.short.outcome} onRetry={again} onClose={onClose} />
        )}
      </div>
      <p className="text-center text-xs text-ink-3">No real money and no real order.</p>
    </div>
  );
}

type Outcome<State> = Extract<PracticeShortView['outcome'], { state: State }>;
const wordsFor = ({ symbol, currency }: PracticeShortView) => ({ symbol, share: (value: number) => priceWords(value, currency ?? 'unknown'), money: (value: number) => moneyNamed(value, currency) });
const Split = ({ short }: { short: PracticeShortView }) => (short.split ? <p data-split className="text-xs text-ink-3">The share has split since you opened this, so the shares and prices are in today&apos;s shares.</p> : null);

/** The loss with its sign, or a gain. */
function made(lost: number, currency: string | null) {
  return { value: lost === 0 ? moneyNamed(0, currency) : signedMoneyNamed(-lost, currency), tone: lost > 0 ? 'down' as const : lost < 0 ? 'up' as const : 'flat' as const };
}

function Open({ short, outcome, buying, trouble, onBuyBack, onRetry }: { short: PracticeShortView; outcome: Outcome<'open'>; buying: boolean; trouble: Said | null; onBuyBack: (price: number) => void; onRetry: () => void }) {
  const { share, money } = wordsFor(short);
  const { price, from, lost, unread } = outcome;
  const old = price !== null && outcome.oldDay ? oldPriceDayWords(outcome.oldDay) : null;
  const buyBack = price === null ? null : (
    <>
      {old ? <Notice kind="caution" headline={`The latest price Lyra has is from ${old}.`} lines={[`It was ${share(price)}.`, 'The price now may be very different.']} /> : null}
      {trouble ? <Notice kind="caution" headline={trouble.headline} lines={trouble.lines} /> : null}
      <Action block quiet={unread !== null} disabled={buying} onClick={() => onBuyBack(price)}>{buying ? 'Buying back...' : `Buy back ${count(short.quantity)} ${old ? `at the ${old} price` : 'with pretend money'}`}</Action>
    </>
  );
  const kept = (
    <ListCard label="What it holds">
      <KeyValueRow label="Sold for" second="After the fee" value={money(short.broughtIn)} />
      {price === null ? null : <KeyValueRow label="Buying back now" second="Before costs" value={money(price * short.quantity)} />}
      <KeyValueRow label="Set aside" value={money(short.setAside)} />
    </ListCard>
  );

  if (unread) {
    const { what, lastRead } = unread;
    return (
      <>
        <Notice kind="caution" headline={what === 'prices' ? 'Its prices could not be read.' : what === 'splits' ? 'Lyra could not read whether the share has split.' : `Prices for ${dayInWords(what.day)} could not be read.`} lines={['Lyra cannot tell if this short closed.', 'The loss can be bigger than you see.']} />
        {lastRead ? (
          <section className={CARD}>
            <HeadlineFigure label={lastRead.lost < 0 ? 'Gain at the last close read' : 'Loss at the last close read'} value={made(lastRead.lost, short.currency).value} valueTone={made(lastRead.lost, short.currency).tone} lines={[{ figure: 'No limit', tone: 'down', words: 'to what comes next' }]} note={`Prices: Yahoo Finance, ${dayInWords(lastRead.day)} close`} />
            <Split short={short} />
          </section>
        ) : null}
        <Action block onClick={onRetry}>Try again</Action>
        {buyBack}
      </>
    );
  }
  if (price === null || lost === null) {
    return (
      <>
        <Notice kind="caution" headline="Lyra has no price for this share right now." lines={["It can't be bought back yet.", 'Your short is unchanged.']} />
        <Action block onClick={onRetry}>Try again</Action>
        {kept}
      </>
    );
  }
  const past = price >= short.closesAt;
  return (
    <>
      <section className={CARD}>
        <HeadlineFigure label={lost > 0 ? 'Loss so far' : lost < 0 ? 'Gain so far' : 'So far'} value={made(lost, short.currency).value} valueTone={made(lost, short.currency).tone} lines={[{ figure: 'No limit', tone: 'down', words: lost < 0 ? 'to what it can lose' : 'to what comes next' }]} note={from ? orderPriceWords(from) : undefined} />
        <ShortTrack soldAt={short.soldAt} now={price} closesAt={short.closesAt} currency={short.currency ?? 'unknown'} />
        <Split short={short} />
      </section>
      {past ? <Says bold={`The price is past ${share(short.closesAt)}.`} lines={['Lyra buys the shares back once that day has closed, so the loss can still change.']} />
        : <Says bold={`It closes itself at ${share(short.closesAt)}.`} lines={['That uses up the money set aside.', 'A jump can take it past that.']} />}
      {kept}
      {buyBack}
    </>
  );
}

function Over({ short, outcome, onRetry, onClose }: { short: PracticeShortView; outcome: Outcome<'saving' | 'closed' | 'bought_back'>; onRetry: () => void; onClose: () => void }) {
  const { symbol, share, money } = wordsFor(short);
  const account = <Action block quiet onClick={onClose}>See your practice account</Action>;
  const pictured = (closed?: { price: number; jump: boolean }) => (
    <>
      <OrderBars bars={short.bars} own={[{ price: short.closesAt, name: `Closes at ${share(short.closesAt)}`, tone: 'red' }]} firstDay={short.bars[0]?.day ?? short.firstDay} traded={closed ? { price: closed.price, word: 'Closed' } : undefined} jump={closed?.jump} />
      {short.bars.some((bar) => bar.range) ? <Says small lines={BAR_WORDS} /> : null}
    </>
  );
  if (outcome.state === 'saving') {
    return (
      <>
        <Notice kind="caution" headline={`It closed itself on ${dayInWords(outcome.on)}.`} lines={['Lyra could not save that just now, and tries again each time you open your practice account.']} />
        <Action block onClick={onRetry}>Try again</Action>
        <section className={CARD}>{pictured()}<Split short={short} /></section>
      </>
    );
  }
  const { value, tone } = made(outcome.lost, short.currency);
  const figure = <HeadlineFigure label={`${outcome.state === 'closed' ? 'Closed itself' : 'Bought back'} ${dayInWords(outcome.on)}`} value={value} valueTone={tone} note={`At ${share(outcome.price)} a share, with both fees`} />;
  if (outcome.state === 'bought_back') return <><section className={CARD}>{figure}<Split short={short} /></section>{account}</>;

  const { below, more, day } = outcome;
  if (below) {
    return (
      <>
        <section className={CARD}>
          {figure}
          <LossPast name="You had" had={below.had} lost={below.lost} currency={below.currency} />
          <ul><KeyValueRow label="Below nought" value={moneyNamed(below.now, below.currency)} /></ul>
          <Says bold="You lost more than you had." lines={['With real money you would owe this.']} />
          <Split short={short} />
        </section>
        {account}
        {day ? <p className="text-center text-xs text-ink-3">{symbol} jumped past {share(short.closesAt)}, to open at {share(day.open)} (Yahoo Finance).</p> : null}
      </>
    );
  }
  return (
    <>
      <section className={CARD}>
        {figure}
        {pictured({ price: outcome.price, jump: more > 0 })}
        {more > 0 ? <LossPast name="Set aside" had={short.setAside} lost={outcome.lost} currency={short.currency ?? 'unknown'} /> : null}
        {more > 0 ? <Says bold="You lost more than you set aside." lines={[day ? `It opened at ${share(day.open)}, past ${share(short.closesAt)}.` : null, `The other ${money(more)} came out of your practice cash.`]} />
          : <Says bold="The money set aside is used up." lines={[`${symbol} reached ${share(short.closesAt)}, so Lyra bought the shares back.`, 'A real broker can act sooner, without asking.']} />}
        <Split short={short} />
      </section>
      {account}
      <p className="text-center text-xs text-ink-3">Worked out after the close, from Yahoo Finance prices.</p>
    </>
  );
}
