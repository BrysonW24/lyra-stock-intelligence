'use client';

import { useState } from 'react';
import { breakBeforeDay, NAME_WHOLE, rateWords } from '@/components/practice/PretendTradeSheet';
import { LossColumns } from '@/components/practice/ShortPictures';
import { OfferLoading, OfferStopped, useOffer, usePlacing } from '@/components/practice/waiting-ticket';
import { Action, KeyValueRow, ListCard, Notice, TextAction, TickerRow } from '@/components/ScreenKit';
import { StatTiles } from '@/components/ScreenKitCards';
import { Segmented } from '@/components/ScreenKitForms';
import { dayInWords } from '@/lib/local-day';
import { orderPriceWords } from '@/lib/mark-price';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import type { PracticeShortOffer } from '@/lib/trading/practice-shorts';
import { closesAt, mostGained, setAsideForShort, sharesToShort, shortAt } from '@/lib/trading/short-rules';

/**
 * The short ticket (practice-account-orders-v3-b.html, S1): what it gains or loses at each price, with no limit to the
 * loss, before the button. What it sets aside and the price it closes itself at are the same sums the server makes, and
 * the server checks all of it again when it is pressed. Pretend money only.
 */
export function ShortTicket({ symbol, busy, setBusy, onCompany, onOpened, onClose }: {
  symbol: string; busy: boolean; setBusy: (on: boolean) => void; onCompany: () => void; /** It is open: its own screen is next. */ onOpened: (id: string) => void; onClose: () => void;
}) {
  const { read, again } = useOffer<PracticeShortOffer>('short_offer', symbol);
  const [picked, setPicked] = useState<number | null>(null);
  const { trouble, setTrouble, sent, signIn, place } = usePlacing<{ shares: number; price: number }>({ placing: busy, setPlacing: setBusy, again, onPlaced: onOpened });

  if (read.at === 'reading') return <OfferLoading line="Reading the price and your practice cash..." />;
  if (read.at === 'stopped' || signIn) {
    return (
      <>
        <OfferStopped refused={read.at === 'stopped' ? read.refused : null} signIn={signIn} nothing="Nothing was shorted." again={again} onClose={onClose} />
        {signIn ? null : <TextAction label="Change company" onClick={onCompany} />}
      </>
    );
  }

  const { offer } = read;
  const { account, currency, money, price } = offer;
  const locked = busy || sent !== null;
  const amount = offer.amounts.find((one) => one === picked) ?? offer.amounts[Math.min(1, offer.amounts.length - 1)];
  const count = (one: number) => sharesToShort(one, price, money, offer.cash);
  const shares = amount === undefined ? 0 : count(amount);
  const enough = shares === 0 ? offer.amounts.find((one) => count(one) > 0) : undefined;
  const whole = (value: number) => wholeMoneyNamed(value, account);
  const sale = shares > 0 ? shortAt(shares, price, money.changes) : null;
  const closes = sale ? closesAt(sale) : 0;
  return (
    <>
      <div className={NAME_WHOLE}>
        <ListCard label="The company">
          <TickerRow symbol={offer.symbol} company={offer.company} value={moneyNamed(price, currency)} sub={breakBeforeDay(offer.move.text)} subTone={offer.move.tone} />
        </ListCard>
      </div>
      {locked ? null : <TextAction label="Change company" onClick={onCompany} />}
      {amount === undefined ? (
        <>
          <Notice kind="caution" headline={`You have ${moneyNamed(offer.cash, account)} of practice cash free.`} lines={[`The smallest short here sets aside about ${whole(offer.smallest / 2)}.`]} />
          <Action block quiet onClick={onClose}>Back to your practice account</Action>
        </>
      ) : (
        <>
          <fieldset disabled={locked}>
            <p className="mb-1 text-sub font-medium text-ink">How much pretend money</p>
            <Segmented label="How much pretend money" value={String(amount)} onChange={(value) => { if (!locked) { setPicked(Number(value)); setTrouble(null); } }} options={offer.amounts.map((one) => ({ value: String(one), label: whole(one) }))} />
          </fieldset>
          {sale ? (
            <>
              <section aria-label="What it gains or loses" className="terminal-panel space-y-2 rounded-panel p-4">
                <LossColumns sale={sale} price={price} perUnit={money.perUnit} account={account} currency={currency} />
                <div className="text-xs text-ink-3">
                  <p>Share price when you buy back, in {currency === 'AUD' ? 'A$' : 'US$'}.</p>
                  <p>{money.changes ? 'Both fees and the cost of changing money are counted.' : 'Both fees are counted.'}</p>
                  <p>{orderPriceWords(offer.from)}</p>
                  {offer.rate ? <p>{rateWords(offer, offer.rate.rate)}, Yahoo Finance&apos;s rate for {dayInWords(offer.rate.day)}</p> : null}
                </div>
              </section>
              <p className="text-sub font-semibold text-ink">You sell borrowed shares now and must buy them back later, at any price.</p>
              <ListCard label="What it sets aside">
                <KeyValueRow label="Set aside" second="Half of the sale" value={moneyNamed(setAsideForShort(sale) * money.perUnit, account)} />
                <KeyValueRow label="Closes itself at" second={`A ${Math.round((closes / price - 1) * 100)}% rise uses that up, and a jump can cost more`} value={moneyNamed(closes, currency)} />
                <KeyValueRow label="Borrowing fee" second="A real short pays one" value="Not counted" />
              </ListCard>
              <StatTiles tiles={[{ label: 'Most you can gain', figure: whole(mostGained(sale) * money.perUnit), tone: 'up' }, { label: 'Most you can lose', figure: 'No limit', tone: 'down' }]} />
            </>
          ) : <Notice kind="caution" headline={`One share is ${moneyNamed(price * money.perUnit, account)}.`} lines={[`That is more than ${whole(amount)}, so this shorts nothing.`]} />}
          {trouble ? <Notice kind="caution" headline={trouble.headline} lines={trouble.lines} /> : null}
          {sent || sale ? <Action block disabled={busy} onClick={() => void place('short', offer.symbol, sale ? { shares, price } : null)}>{busy ? 'Opening...' : sent ? 'Open the same short again' : `Short ${shares.toLocaleString('en-AU')} with pretend money`}</Action>
            : enough ? <Action block onClick={() => setPicked(enough)}>Use {whole(enough)} instead</Action>
            : <Action block quiet onClick={onCompany}>Pick another company</Action>}
        </>
      )}
    </>
  );
}
