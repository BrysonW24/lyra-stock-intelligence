'use client';

import { Sentences } from '@/components/Sentences';
import { OrderBars, OrderLine, WaitBar, yourLimit, yourPrice, yourStop, type OwnLine } from '@/components/practice/OrderPictures';
import { sharesWords } from '@/components/practice/PretendTradeSheet';
import type { SaleStart } from '@/components/practice/SellTicket';
import { Action, HeadlineFigure, Notice } from '@/components/ScreenKit';
import { dayInWords } from '@/lib/local-day';
import { signedMoneyNamed } from '@/lib/money-named';
import type { PracticeSaleView } from '@/lib/trading/practice-orders';
import type { SellKind } from '@/lib/trading/waiting-orders';

const TITLE: Record<SellKind, string> = { limit: 'limit order', stop: 'stop', stop_limit: 'stop-limit' };
export const saleTitle = ({ symbol, sells }: PracticeSaleView) => `${symbol} ${TITLE[sells]}`;
/** "Sells 6 after a fall to US$140.00", "Stop US$140.00, limit US$135.00". */
export function saleSub({ sells, quantity, stop, limit }: PracticeSaleView, share: (value: number) => string): string {
  if (sells === 'stop_limit') return `Stop ${share(stop ?? 0)}, limit ${share(limit ?? 0)}`;
  const count = quantity.toLocaleString('en-AU');
  return sells === 'stop' ? `Sells ${count} after a fall to ${share(stop ?? 0)}` : `Sells ${count} at ${share(limit ?? 0)} or more`;
}

/** A few plain sentences, one to a line, the first in bold when it is the news. */
export function Says({ bold, lines, small = false }: { bold?: string; lines: Array<string | null>; small?: boolean }) {
  return (
    <div className={small ? 'text-xs text-ink-3' : 'text-sub text-ink-2'}>
      {bold ? <p className="font-semibold text-ink">{bold}</p> : null}
      {lines.map((line) => (line ? <p key={line}>{line}</p> : null))}
    </div>
  );
}
export const BAR_WORDS = ['A bar a day, lowest price to highest.', 'A hollow bar is a day that ended higher.'];

const CARD = 'terminal-panel space-y-3 rounded-panel p-4';
const Worked = () => <p className="text-center text-xs text-ink-3">Worked out after the close, from Yahoo Finance prices.</p>;

/**
 * A pretend sale's own screen (practice-account-orders-v3.html, frames 9 and 10, and W6, W8 and W9): still waiting, sold,
 * ended, not checked or cancelled. A stop that ended says first that nothing sells for the reader now, because they still
 * hold the shares.
 */
export function SaleOrder({ order, share, cancelling, trouble, onCancel, onRetry, onClose, onAgain }: {
  order: PracticeSaleView; share: (value: number) => string; cancelling: boolean; trouble: string; onCancel: () => void; onRetry: () => void; onClose: () => void; onAgain: (start: SaleStart) => void;
}) {
  const { outcome, bars, sells, stop, limit, held, paid, firstDay, endsOn, today, currency } = order;
  const name = sells === 'limit' ? 'order' : sells === 'stop' ? 'stop' : 'stop-limit';
  const last = bars[bars.length - 1];
  const own: OwnLine[] = [...(stop === null ? [] : [yourStop(stop)]), ...(limit === null ? [] : [sells === 'limit' ? yourPrice(limit) : yourLimit(limit)])];
  const stillHeld = held ? `You still hold ${sharesWords(held)}.` : null;
  const account = <Action block quiet onClick={onClose}>See your practice account</Action>;
  const placeAgain = (words: string, quiet = false) => <Action block quiet={quiet} onClick={() => onAgain({ symbol: order.symbol, sells, ...(stop === null ? {} : { stop }), ...(limit === null ? {} : { limit }) })}>{words}</Action>;
  const anotherOne = sells === 'limit' ? placeAgain('Place it again', true) : placeAgain(`Set a new pretend ${name}`);
  const split = order.split ? <p data-split className="text-xs text-ink-3">The share has split since you placed this, so the shares and your prices are in today&apos;s shares.</p> : null;
  const wait = (ended = false) => (
    <section aria-label="How long it waits" className={CARD}>
      <h2 className="text-body font-[650] text-ink">{ended ? 'How long it waited' : 'How long it waits'}</h2>
      <WaitBar firstDay={firstDay} endsOn={endsOn} now={today} ended={ended} />
    </section>
  );
  const cancel = (
    <>
      {trouble ? <Notice kind="caution" headline={trouble} /> : null}
      <Action block quiet disabled={cancelling} onClick={onCancel}>{cancelling ? 'Cancelling...' : 'Cancel the pretend order'}</Action>
    </>
  );
  const pictured = (sold?: { price: number; gap: boolean }) => (
    <>
      <OrderBars bars={bars} own={own} between={sells === 'stop_limit'} firstDay={firstDay} traded={sold ? { price: sold.price, word: 'Sold' } : undefined} gap={sold?.gap} />
      {bars.some((bar) => bar.range) ? <Says small lines={BAR_WORDS} /> : null}
    </>
  );

  if (outcome.state === 'waiting') {
    const passed = outcome.stopReachedOn;
    if (passed && limit !== null && last) {
      const made = paid !== null && held ? (last.close - paid) * held : null;
      return (
        <>
          <section className={CARD}>
            <HeadlineFigure label={`Not sold ${dayInWords(last.day)}`} value={share(last.close)} tone={made === null || made === 0 ? 'flat' : made < 0 ? 'down' : 'up'}
              change={made === null ? undefined : `${signedMoneyNamed(made, currency)} if sold at this price`} note={<><span className="block">At the close.</span>{stillHeld ? <span className="block">{stillHeld}</span> : null}</>} />
            {pictured()}
            <Says bold="The price jumped past both." lines={[passed === last.day ? null : `That was on ${dayInWords(passed)}.`, `It now waits for ${share(limit)} or more.`]} />
            {split}
          </section>
          {wait()}
          {cancel}
          <Worked />
        </>
      );
    }
    const from = stop ?? limit ?? 0;
    const over = last ? last.close - from : 0;
    const to = sells === 'limit' ? 'your price' : 'your stop';
    const gap = over > 0 ? `${share(over)} above ${to}` : over < 0 ? `${share(-over)} below ${to}` : `At ${to}`;
    return (
      <>
        <section className={CARD}>
          <HeadlineFigure label="Still waiting" value={last ? share(last.close) : 'No price read yet'} sub={last ? gap : undefined} note={last ? `Yahoo Finance, ${dayInWords(last.day)} close` : undefined} />
          {/* The last close can be past the reader's price before a day that counts has come. */}
          {(sells === 'limit' ? over >= 0 : over <= 0) && today <= firstDay ? <p className="text-sub text-ink-2">The first day it can sell is {dayInWords(firstDay)}.</p> : null}
          {pictured()}
          {split}
        </section>
        {wait()}
        {cancel}
      </>
    );
  }
  if (outcome.state === 'not_checked') {
    const { what } = outcome;
    return (
      <>
        <Notice kind="caution" headline={`Your ${name} is not being checked.`} lines={what === 'splits' ? ['Lyra could not read whether the share has split.', 'It waits as it was until Lyra can.']
          : what === 'prices' ? ['Lyra could not read its prices just now.', 'It waits as it was until Lyra can.']
          : [`No prices for ${dayInWords(what.day)}.`, 'The share may be paused, or Lyra could not read them.', 'Later days wait until it can.']} />
        <Action block onClick={onRetry}>Try again</Action>
        {last ? <section className={CARD}>{pictured()}<p className="text-xs text-ink-3">Last prices: Yahoo Finance, {dayInWords(last.day)}.</p>{split}</section> : null}
        {wait()}
        {cancel}
      </>
    );
  }
  if (outcome.state === 'saving') {
    return (
      <>
        <Notice kind="caution" headline={`Your ${sells === 'limit' ? 'price' : 'stop'} was reached on ${dayInWords(outcome.on)}.`} lines={['Lyra could not save the pretend sale just now, and tries again each time you open your practice account.']} />
        <Action block onClick={onRetry}>Try again</Action>
        <section className={CARD}>{pictured()}{split}</section>
      </>
    );
  }
  if (outcome.state === 'filled') {
    const { price, made, day } = outcome;
    // A stop has no floor: a day that opens under it sells at that open.
    const jumped = stop !== null && day !== null && day.open < stop;
    const under = stop === null ? 0 : stop - price;
    return (
      <>
        <section className={CARD}>
          <HeadlineFigure label={`Sold ${dayInWords(outcome.on)}`} value={share(price)} unit="a share" tone={made === null || made === 0 ? 'flat' : made < 0 ? 'down' : 'up'}
            change={made === null ? undefined : `${signedMoneyNamed(made, currency)} price change before fees`} note={made === null ? undefined : <Sentences plain headline="Fees and currency costs can change this result." lines={['Your practice account shows the overall realised total.']} />} />
          {pictured({ price, gap: jumped })}
          {sells === 'limit' ? (
            <Says bold={day && limit !== null && day.open >= limit ? 'The day opened at your price or over it.' : 'Your price was reached.'} lines={[day ? `The day's high was ${share(day.high)}.` : null, 'A real order can still miss.']} />
          ) : jumped ? (
            <Says bold={`${share(under)} a share below your stop.`} lines={[`It opened at ${share(day.open)}, past your stop.`]} />
          ) : (
            <Says bold="Your stop was reached." lines={[day ? `The day's low was ${share(day.low)}.` : null, 'A real stop can sell lower.']} />
          )}
          {split}
        </section>
        {account}
        <Worked />
      </>
    );
  }
  if (outcome.state === 'cancelled') {
    return (
      <>
        <section className={CARD}><HeadlineFigure label="Cancelled" value="Nothing sold" note={stillHeld ?? undefined} /></section>
        {held ? anotherOne : null}
        {account}
      </>
    );
  }
  const unread = outcome.unreadDay ? `No prices for ${dayInWords(outcome.unreadDay)}.` : null;
  if (sells !== 'limit') {
    return (
      <>
        <Notice kind="caution" headline="Nothing sells for you now." lines={[`Your ${name} ended ${dayInWords(endsOn)}.`, ...(stillHeld ? [stillHeld] : [])]} />
        {wait(true)}
        {unread ? <section className={CARD}><Says bold={unread} lines={['Lyra stopped checking there, so it cannot say if your stop was reached.']} /></section> : null}
        {split}
        {held === 0 ? null : anotherOne}
        {account}
      </>
    );
  }
  const highest = outcome.highs.length ? outcome.highs.reduce((most, one) => (one.high > most.high ? one : most)) : null;
  return (
    <>
      <section className={CARD}>
        <HeadlineFigure label={`Ended ${dayInWords(endsOn)}`} value="Nothing sold" note={stillHeld ?? undefined} />
        {highest && limit !== null ? (
          <>
            <OrderLine points={outcome.highs.map(({ day, high }) => ({ day, price: high }))} own={own} currency={currency ?? 'unknown'} what="Each day's highest price" />
            <Says small lines={["Each day's highest price.", `Yahoo Finance, to ${dayInWords(outcome.highs[outcome.highs.length - 1]!.day)}.`]} />
            {highest.high < limit ? <Says bold={`It came within ${share(limit - highest.high)}.`} lines={[`The highest was ${share(highest.high)}, on ${dayInWords(highest.day)}.`]} /> : null}
          </>
        ) : (
          <Says lines={unread ? [unread, 'Lyra stopped checking there, so it cannot say if it would have sold.'] : ['Lyra cannot read its days just now, so there is no picture.']} />
        )}
        {split}
      </section>
      {highest ? null : wait(true)}
      {held === 0 ? null : anotherOne}
      {account}
    </>
  );
}
