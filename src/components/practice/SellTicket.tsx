'use client';

import { Sentences } from '@/components/Sentences';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TrendingUp } from 'lucide-react';
import { KindRow, OrderLine, WaitBar, youPaid, yourLimit, yourPrice, yourStop, type OwnLine, type SaleKind } from '@/components/practice/OrderPictures';
import { levelOf } from '@/components/practice/level';
import { NAME_WHOLE, post, sharesWords, type Refused } from '@/components/practice/PretendTradeSheet';
import { OfferLoading, OfferStopped, ORDERS_ADDRESS, useOffer, usePlacing } from '@/components/practice/waiting-ticket';
import { Action, EmptyState, KeyValueRow, ListCard, Notice, PlainRow, TextAction, TickerRow } from '@/components/ScreenKit';
import { fieldLabelClass, TextField } from '@/components/ScreenKitForms';
import { TickerLogo } from '@/components/TickerLogo';
import { priceWords } from '@/components/tickers/candles';
import { dayInWords } from '@/lib/local-day';
import { oldPriceDayWords, orderPriceWords, soldAtOldPriceWords } from '@/lib/mark-price';
import { moneyNamed, signedMoneyNamed } from '@/lib/money-named';
import type { OvernightFall, PracticeSaleOffer, SoldNow } from '@/lib/trading/practice-sales';
import { sellWrong, soldAt, usesLimit, usesStop, type SellKind, type SellPrices } from '@/lib/trading/waiting-orders';

/** A sale placed again: its company, its kind and its prices are typed in, and nothing is placed until it is pressed. */
export interface SaleStart extends SellPrices {
  market?: undefined;
  symbol: string;
  sells: SellKind;
}
export interface HeldShares {
  symbol: string;
  quantity: number;
}

const NOTHING = 'Nothing was sold and no new order was placed.';
const typedPrice = (price: number | undefined) => (!price ? '' : price >= 1 ? price.toFixed(2) : String(price));
/** "US$140", and cents only where there are some. */
const short = (price: number, currency: string) => priceWords(price, currency).replace(/\.00$/, '');

const inWords = (day: string, parts: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-AU', { ...parts, timeZone: 'UTC' });
/** "18 to 19 August", or "31 August to 1 September". */
const nightWords = (from: string, to: string) =>
  `${inWords(from, from.slice(0, 7) === to.slice(0, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'long' })} to ${inWords(to, { day: 'numeric', month: 'long' })}`;
const fallWords = (percent: number) => (percent < 1 ? 'less than 1%' : `${Math.round(percent)}%`);

/** What a stop cannot stop: the share's own biggest jump down between one day and the next. */
function Overnight({ fall, currency }: { fall: OvernightFall; currency: string }) {
  return (
    <div data-overnight>
      <p className="text-sub text-ink">Its biggest overnight fall {fall.since ? `since ${inWords(fall.since, { day: 'numeric', month: 'long' })}` : 'in a year'} was {fallWords(fall.percent)}.</p>
      <p className="text-xs text-ink-3">{priceWords(fall.from.price, currency)} to {priceWords(fall.to.price, currency)}, {nightWords(fall.from.day, fall.to.day)} (Yahoo Finance).</p>
    </div>
  );
}

/**
 * Selling on the practice ticket (practice-account-orders-v3.html, frames 3, 6, 7 and 20): pick one of the companies
 * held, then how it should sell. A sale is of every share held of it. The server checks all of it again when it is
 * placed, and nothing here can reach a broker.
 */
export function Selling({ held, start, busy, setBusy, onBuy, onMoved, onPlaced, onClose }: {
  /** Undefined while the practice account is read. */
  held?: readonly HeldShares[];
  start?: SaleStart;
  busy: boolean;
  setBusy: (on: boolean) => void;
  onBuy: () => void;
  /** What was pressed has gone from the screen. */
  onMoved: () => void;
  onPlaced: (id: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(start?.symbol ?? null);
  // A sale that is done takes its shares out of the account while its own words are still up, so the pick is kept.
  const symbol = picked ?? (held?.length === 1 ? held[0]!.symbol : null);
  const pick = (to: string | null) => {
    setPicked(to);
    onMoved();
  };
  useEffect(() => {
    if (!picked && held?.length === 1) setPicked(held[0]!.symbol);
  }, [picked, held]);

  if (symbol) {
    return <OneCompany key={symbol} symbol={symbol} start={start?.symbol === symbol ? start : undefined} busy={busy} setBusy={setBusy} onCompany={(held?.length ?? 0) > 1 ? () => pick(null) : undefined} onMoved={onMoved} onPlaced={onPlaced} onClose={onClose} />;
  }
  if (!held) return <OfferLoading line="Reading your practice account..." />;
  if (held.length === 0) {
    return (
      <section className="terminal-panel rounded-panel">
        <EmptyState icon={TrendingUp} group="practice" line="No pretend shares to sell yet" action={<Action onClick={onBuy}>Buy with pretend money</Action>} />
      </section>
    );
  }
  return (
    <ListCard title="Which shares?">
      {held.map((one) => <PlainRow key={one.symbol} tall chevron lead={<TickerLogo symbol={one.symbol} size={20} />} name={one.symbol} second={`${sharesWords(one.quantity)} held`} onClick={() => pick(one.symbol)} />)}
    </ListCard>
  );
}

function OneCompany({ symbol, start, busy, setBusy, onCompany, onMoved, onPlaced, onClose }: {
  symbol: string; start?: SaleStart; busy: boolean; setBusy: (on: boolean) => void; onCompany?: () => void; onMoved: () => void; onPlaced: (id: string) => void; onClose: () => void;
}) {
  const [kind, setKind] = useState<SaleKind | null>(start?.sells ?? null);
  const { read, again } = useOffer<PracticeSaleOffer>('sell_offer', symbol);
  const pick = (to: SaleKind | null) => {
    setKind(to);
    onMoved();
  };
  if (read.at === 'reading') return <OfferLoading line="Reading the price and your shares..." />;
  if (read.at === 'stopped') return <OfferStopped refused={read.refused} signIn={false} nothing={NOTHING} again={again} onClose={onClose} />;

  const { offer } = read;
  const company = (
    <>
      <div className={NAME_WHOLE}>
        <ListCard label="The company">
          <TickerRow symbol={offer.symbol} company={offer.company} value={moneyNamed(offer.price, offer.currency)} sub={`${sharesWords(offer.shares)} held`} />
        </ListCard>
      </div>
      {onCompany && !busy ? <TextAction label="Change company" onClick={onCompany} /> : null}
    </>
  );
  const shared = { offer, again, busy, setBusy, company, onKind: () => pick(null), onClose };
  if (kind === 'market') return <SellNow {...shared} />;
  // Its shares are in an order already, or its price is old: only a sale at the latest price is left.
  const onlyNow = offer.waiting !== null || offer.oldDay !== null;
  if (kind && !onlyNow) return <SellLater key={kind} kind={kind} start={start?.sells === kind ? start : undefined} onPlaced={onPlaced} {...shared} />;
  return (
    <>
      {company}
      {offer.waiting ? (
        <>
          <Notice headline="A pretend order already waits on these shares." lines={['They cannot be in a second one.', 'A sale now cancels it.']} />
          <Action block quiet onClick={() => onPlaced(offer.waiting!.id)}>See that order</Action>
        </>
      ) : offer.oldDay ? (
        <Notice kind="caution" headline={`The latest price Lyra has is from ${oldPriceDayWords(offer.oldDay)}.`} lines={['No order can wait until there is a new one.']} />
      ) : null}
      <ListCard title="How should it sell?">
        <KindRow sale kind="market" onClick={() => pick('market')} />
        {onlyNow ? null : (['limit', 'stop', 'stop_limit'] as const).map((one) => <KindRow key={one} sale kind={one} onClick={() => pick(one)} />)}
      </ListCard>
      <p className="text-xs text-ink-3">{orderPriceWords(offer.from)}</p>
    </>
  );
}

interface TicketProps {
  offer: PracticeSaleOffer;
  again: () => Promise<void>;
  busy: boolean;
  setBusy: (on: boolean) => void;
  company: ReactNode;
  onKind: () => void;
  onClose: () => void;
}

const FIGURES_WHOLE = '[&_[data-key-value]>b]:shrink-0 [&_[data-key-value]>b]:whitespace-nowrap';

/** Everything held, at the latest price. */
function SellNow({ offer, again, busy, setBusy, company, onKind, onClose }: TicketProps) {
  const [said, setSaid] = useState<{ headline: string; lines?: string[]; look?: boolean; signIn?: boolean } | null>(null);
  const [sold, setSold] = useState<Extract<SoldNow, { ok: true }> | null>(null);
  const here = useRef(true);
  const sending = useRef(false);
  const [selectionId] = useState(() => crypto.randomUUID());
  const [typedQuantity, setTypedQuantity] = useState(String(offer.shares));
  const done = useRef<HTMLDivElement>(null);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  useEffect(() => {
    if (sold) done.current?.focus();
  }, [sold]);

  const { currency, shares, oldDay, now } = offer;
  const old = oldDay ? oldPriceDayWords(oldDay) : null;
  const quantity = Number(typedQuantity);
  const validQuantity = typedQuantity.trim() !== '' && Number.isFinite(quantity) && quantity > 0 && quantity <= shares && /^\d+(?:\.\d{1,6})?$/.test(typedQuantity.trim());
  const partial = validQuantity && quantity < shares;
  const sell = async () => {
    if (busy || sending.current || !validQuantity) return;
    sending.current = true;
    setBusy(true);
    setSaid(null);
    const reply = await post<Extract<SoldNow, { ok: true }>>({ action: 'sell_now', symbol: offer.symbol, shares, ...(partial ? { quantity, selectionId } : {}), price: offer.price }, ORDERS_ADDRESS);
    if (!here.current) return;
    sending.current = false;
    setBusy(false);
    if (reply?.answer.ok) return setSold(reply.answer as Extract<SoldNow, { ok: true }>);
    const refused = reply?.answer as (Refused & Partial<Extract<SoldNow, { ok: false }>>) | undefined;
    // With no answer of Lyra's own it may have been sold, so selling again is not offered.
    if (!refused?.reason || reply!.status >= 500) return setSaid({ look: true, headline: 'Lyra did not get an answer.', lines: ['Check your practice account before you try again.'] });
    setSaid({ headline: refused.reason, lines: refused.lines, look: refused.look, signIn: refused.signIn });
    if (refused.checkAgain) await again();
  };

  if (sold) {
    return (
      <div ref={done} tabIndex={-1} className="space-y-3 outline-none">
        <Notice kind="good" headline={oldDay ? `${soldAtOldPriceWords({ symbol: sold.symbol, quantity: sold.shares, oldPriceDay: oldDay })}.` : `${sold.shares.toLocaleString('en-AU')} ${sold.symbol} sold with pretend money.`}
          lines={[`At ${priceWords(sold.price, sold.currency ?? 'unknown')} a share.`, ...(sold.made === null ? [] : [`${signedMoneyNamed(sold.made, sold.currency)} on this trade, with every fee in it.`])]} />
        <Action block quiet onClick={onClose}>See your practice account</Action>
      </div>
    );
  }
  return (
    <>
      {company}
      <ListCard label="The kind of order"><KindRow sale kind="market" picked disabled={busy || said?.look} onClick={onKind} /></ListCard>
      <TextField label="Shares to sell" inputMode="decimal" value={typedQuantity} onChange={setTypedQuantity} error={typedQuantity.trim() && !validQuantity ? `Enter more than 0 and no more than ${sharesWords(shares)}.` : undefined} input={{ autoComplete: 'off' }} />
      <p className="text-small text-ink-2"><span className="block">{sharesWords(shares)} held.</span><span className="block">{validQuantity ? `${sharesWords(shares - quantity)} would remain.` : 'Choose a valid amount to sell.'}</span></p>
      {partial ? <p className="text-small text-ink-2"><Sentences plain headline="Lyra sells the oldest practice shares first." lines={['Their buy fees are shared by quantity, with one sale fee.']} /></p> : null}
      <div className={FIGURES_WHOLE}>
        <ListCard label="What it brings in">
          <KeyValueRow label={validQuantity ? `Sells ${sharesWords(quantity)}` : 'Sells'} second={partial ? 'Worked out after the sale' : now.currencyCost ? 'Less the fee and currency cost' : 'Less the fee'} value={partial || !validQuantity || now.bringsIn === null ? 'Not known' : moneyNamed(now.bringsIn, offer.account)} />
          {!partial && validQuantity ? <KeyValueRow label="Against what you paid" second="Before fees" value={signedMoneyNamed((now.price - offer.paid) * shares, currency)} /> : null}
        </ListCard>
      </div>
      {old ? <Notice kind="caution" headline={`The latest price Lyra has is from ${old}.`} lines={[`It was ${priceWords(offer.price, currency)}.`, 'The price now may be very different.']} /> : null}
      {offer.waiting ? <p className="text-sub text-ink-2">This cancels the pretend order that waits on these shares.</p> : null}
      <p className="text-xs text-ink-3">{orderPriceWords(offer.from)}</p>
      {said ? <Notice kind="caution" headline={said.headline} lines={said.lines} /> : null}
      {said?.signIn ? <Action block href="/auth/login">Sign in</Action>
        : said?.look ? <Action block quiet onClick={onClose}>Back to your practice account</Action>
        : <Action block disabled={busy || !validQuantity} onClick={() => void sell()}>{busy ? 'Selling...' : `${partial ? 'Sell' : 'Close'} ${validQuantity ? sharesWords(quantity) : 'shares'} ${old ? `at the ${old} price` : 'with pretend money'}`}</Action>}
    </>
  );
}

/** A limit, a stop or a stop-limit: it waits for the reader's own prices. */
function SellLater({ offer, again, busy, setBusy, company, onKind, onClose, kind, start, onPlaced }: TicketProps & { kind: SellKind; start?: SaleStart; onPlaced: (id: string) => void }) {
  const [typedStop, setTypedStop] = useState(typedPrice(start?.stop));
  const [typedLimit, setTypedLimit] = useState(typedPrice(start?.limit));
  const { trouble, setTrouble, sent, signIn, place } = usePlacing<{ sells: SellKind } & SellPrices>({ placing: busy, setPlacing: setBusy, again, onPlaced });
  if (signIn) return <OfferStopped refused={null} signIn nothing={NOTHING} again={again} onClose={onClose} />;

  const { currency, shares, paid, price } = offer;
  const locked = busy || sent !== null;
  const stop = usesStop(kind) ? levelOf(typedStop) : null;
  const limit = usesLimit(kind) ? levelOf(typedLimit) : null;
  const wrong = sellWrong(kind, { stop: stop ?? undefined, limit: limit ?? undefined }, price);
  // An empty box is not wrong yet: the button says what it waits for.
  const stopWrong = stop === null ? undefined : wrong.stop;
  const limitWrong = limit === null ? undefined : wrong.limit;
  const empty = usesStop(kind) && stop === null ? 'stop' : usesLimit(kind) && limit === null ? (kind === 'limit' ? 'price' : 'limit') : null;
  const ready = !empty && !stopWrong && !limitWrong;
  const goodStop = stop !== null && !stopWrong ? stop : null;
  const goodLimit = limit !== null && !limitWrong ? limit : null;
  const sign = currency === 'AUD' ? 'A$' : 'US$';
  const ends = dayInWords(offer.endsOn);
  const own: OwnLine[] = [
    ...(kind === 'stop' ? [youPaid(paid)] : []),
    ...(goodStop === null ? [] : [yourStop(goodStop)]),
    ...(goodLimit === null ? [] : [kind === 'limit' ? yourPrice(goodLimit) : yourLimit(goodLimit)]),
  ];
  // A limit never sells for less than its price. A stop has the usual 0.1% off, and no floor.
  const at = kind === 'limit' ? goodLimit : kind === 'stop' && goodStop !== null ? soldAt(goodStop) : null;
  const type = (set: (value: string) => void) => (value: string) => {
    set(value);
    setTrouble(null);
  };
  const stopBox = <TextField label={`Your stop (${sign})`} inputMode="decimal" value={typedStop} onChange={type(setTypedStop)} error={stopWrong} input={{ autoComplete: 'off' }} />;
  return (
    <>
      {company}
      <ListCard label="The kind of order"><KindRow sale kind={kind} picked disabled={locked} onClick={onKind} /></ListCard>
      <fieldset disabled={locked} className={kind === 'limit' ? undefined : 'grid grid-cols-2 items-start gap-3'}>
        {kind === 'stop' ? (
          <>
            {/* Every share held is in it, so this is a fact and not a box to type in. */}
            <div data-shares className="min-w-0">
              <p className={fieldLabelClass}>Shares</p>
              <p className="flex h-[48px] items-center rounded-control bg-well px-[12px] text-body tabular-nums text-ink">{shares.toLocaleString('en-AU')}</p>
            </div>
            {stopBox}
          </>
        ) : kind === 'stop_limit' ? (
          <>
            {stopBox}
            <TextField label={`Your limit (${sign})`} inputMode="decimal" value={typedLimit} onChange={type(setTypedLimit)} error={limitWrong} input={{ autoComplete: 'off' }} />
          </>
        ) : (
          <TextField label={`Least you will take for a share (${sign})`} inputMode="decimal" value={typedLimit} onChange={type(setTypedLimit)} error={limitWrong} input={{ autoComplete: 'off' }} />
        )}
      </fieldset>
      <section aria-label="Your prices against the last days" className="terminal-panel space-y-2 rounded-panel p-4">
        <OrderLine points={offer.line.map(({ day, close }) => ({ day, price: close }))} own={own} between={kind === 'stop_limit'} currency={currency} what="Closing prices" />
        <p className="text-xs text-ink-3">{orderPriceWords(offer.from)}</p>
      </section>
      <section aria-label="How long it waits" className="terminal-panel space-y-3 rounded-panel p-4">
        <WaitBar firstDay={offer.firstDay} endsOn={offer.endsOn} />
        {kind === 'limit' ? (
          <p className="text-sub text-ink-2">If it has not sold by {ends}, the order ends and you keep the shares.</p>
        ) : (
          <div>
            <p className="text-sub font-semibold text-ink">A stop ends too.</p>
            <p className="text-sub text-ink-2">After {ends}, nothing sells for you.</p>
          </div>
        )}
      </section>
      {at === null ? null : (
        <div className={FIGURES_WHOLE}>
          <ListCard label="What it would make or lose"><KeyValueRow label={kind === 'limit' ? 'Sold at your price' : 'Sold at your stop'} second="Before fees" value={signedMoneyNamed((at - paid) * shares, currency)} /></ListCard>
        </div>
      )}
      {kind === 'stop' && offer.fall ? <Overnight fall={offer.fall} currency={currency} /> : null}
      {kind === 'stop_limit' ? (
        <div className="text-sub">
          {ready && goodStop !== null && goodLimit !== null ? <p className="font-semibold text-ink">After {short(goodStop, currency)} is reached, it sells at {short(goodLimit, currency)} or more.</p> : null}
          <p className="text-ink-2">If the price jumps past both, you keep the shares and the loss can grow.</p>
        </div>
      ) : null}
      {trouble ? <Notice kind="caution" headline={trouble.headline} lines={trouble.lines} /> : null}
      {sent || ready ? (
        <Action block disabled={busy} onClick={() => void place('sell', offer.symbol, ready ? { sells: kind, ...(goodStop === null ? {} : { stop: goodStop }), ...(goodLimit === null ? {} : { limit: goodLimit }) } : null)}>
          {busy ? 'Placing...' : sent ? 'Place the same order again' : kind === 'stop' ? 'Set the pretend stop' : 'Place the pretend order'}
        </Action>
      ) : (
        <Action block quiet disabled>{stopWrong ? 'Fix your stop first' : limitWrong ? (kind === 'limit' ? 'Fix your price first' : 'Fix your limit first') : `Enter your ${empty} first`}</Action>
      )}
    </>
  );
}
