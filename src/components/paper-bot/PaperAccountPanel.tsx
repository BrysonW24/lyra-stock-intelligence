'use client';

import { useState, type ReactNode } from 'react';
import { BarChart3, History, Plus, TrendingUp } from 'lucide-react';
import { Action, EmptyState, HeadlineFigure, ICON, KeyValueLine, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { TilesOutline } from '@/components/ScreenKitCharts';
import { DoneLine, OpeningRow } from '@/components/ScreenKitForms';
import { dayAndMonth } from '@/components/practice/OrderPictures';
import { OpeningAmountSheet } from '@/components/practice/OpeningAmountSheet';
import { WaitingForOpen } from '@/components/practice/OpenBuy';
import { Says } from '@/components/practice/SaleOrder';
import { BelowNought } from '@/components/practice/ShortPictures';
import { WhereItSits } from '@/components/practice/WhereItSits';
import { priceWords } from '@/components/tickers/candles';
import { TickerLogo } from '@/components/TickerLogo';
import { CurrencyNotSet } from '@/components/CurrencyNotSet';
import { DEFAULT_PAPER_STARTING_CASH } from '@/lib/edge/costs';
import { markSourceWords, rateSourceWords } from '@/lib/mark-price';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import { signedPct } from '@/lib/portfolio-first-card';
import { MIN_SAMPLE_FOR_CONFIDENCE } from '@/lib/track-record';
import { closedBeforeCurrencyCostWords } from '@/lib/trading/currency-cost-words';
import { SPLITS_UNREAD_HELD, whyNoTotal } from '@/lib/trading/no-total-words';
import { OPENING } from '@/lib/trading/opening-amount';
import { lostWords, type ShortLine } from '@/lib/trading/short-rules';
import { belowWords, onlyTheCash } from '@/lib/trading/start-again-words';
import { freeCash, type FinishedLine, type WaitingLine } from '@/lib/trading/waiting-orders';
import { AccountLineCard, LineOutline } from './AccountLineCard';
import { PaperAccountCharts } from './PaperAccountCharts';
import { PracticePositions } from './PracticePositions';
import type { Account } from './paper-bot-types';
import { cashText, sharePrice, signedMoney } from './paper-money-words';
import { useAccountLine } from './use-account-line';

export { cashText, sharePrice, signedMoney };

interface PaperAccountPanelProps {
  account: Account | null;
  loading?: boolean;
  /** The last read of the account failed, so what is shown is an earlier reading. */
  stale?: boolean;
  closing: string | null;
  onClosePosition: (symbol: string) => void;
  onPropose?: () => void;
  onOpenOrder?: (id: string) => void;
  onOpenShort?: (id: string) => void;
  /** Open a new practice account, which is offered only once this one's cash is below nought. */
  onStartAgain?: () => void;
  /** Read the account again: after a price could not be read, or after what it starts with was changed. Left out, neither can be asked for here. */
  onReload?: () => Promise<void>;
  /** What became of the last sale. It sits over the positions, where the sale was made, and stays when none is left. */
  saleAnswer?: ReactNode;
  /** Orders that are over and whose own screen the reader has opened: they have been told. */
  opened?: readonly string[];
  children?: ReactNode;
}

/** "24 Dec" from a trading day. */
const dayMonth = (session: string) => new Date(`${session}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const KIND = { limit: 'Limit', stop: 'Stop', stop_limit: 'Stop-limit' };
/** "Limit US$180: buy 5", "Stop US$140: sell 6". Cents only where there are some. */
const waitingWords = ({ limit, stop, sells, currency, quantity, notChecked }: WaitingLine) =>
  `${KIND[sells ?? 'limit']} ${priceWords(stop ?? limit ?? 0, currency ?? 'unknown').replace(/\.00$/, '')}: ${notChecked ? 'not checked' : `${sells ? 'sell' : 'buy'} ${quantity.toLocaleString('en-AU')}`}`;
/** "Stop ended 8 Mar: nothing sells now". The shares are still held, so a stop says it as a warning. */
function finishedWords({ end, sells, on, opens }: FinishedLine): string {
  if (opens) return end === 'filled' ? `Bought at the open, ${dayAndMonth(on)}` : `Not bought ${dayAndMonth(on)}: ${end === 'short' ? 'not enough practice cash' : 'no opening price came'}`;
  const [kind, day] = [KIND[sells ?? 'limit'], dayAndMonth(on)];
  if (end === 'filled') return `${kind} ${sells ? 'sold' : 'bought'} ${day}`;
  if (end === 'short') return `${kind} ended ${day}: not enough practice cash`;
  return `${kind} ended ${day}: ${!sells ? 'nothing bought' : sells === 'limit' ? 'nothing sold' : 'nothing sells now'}`;
}

/** One open short's row: the shares owed, and what it has made or lost at the last price. */
function ShortRow({ short, currency, onClick }: { short: ShortLine; currency?: string; onClick: () => void }) {
  const owed = `${short.quantity.toLocaleString('en-AU')} ${short.quantity === 1 ? 'share' : 'shares'} owed`;
  return <PlainRow tall chevron lead={<TickerLogo symbol={short.symbol} size={20} />} name={`${short.symbol} short`} second={short.notChecked ? `${owed}, not checked` : owed}
    value={short.splitsUnread ? 'Not known' : short.priceMissing ? 'No price' : signedMoney(short.made, 0, short.notCounted ? short.currency ?? 'unknown' : currency)} tone={short.priceMissing || !short.made ? 'flat' : short.made < 0 ? 'down' : 'up'} valueNote="No limit" onClick={onClick} />;
}

/** True once the account has an open position or a closed trade: until then the page is its empty state. */
export const hasPaperTrades = (account: Account | null) => !!account && (account.openPositions > 0 || account.closedTrades > 0);

export function PaperAccountPanel({ account, closing, loading, stale, onClosePosition, onPropose, onOpenOrder, onOpenShort, onStartAgain, onReload, saleAnswer, opened = [], children }: PaperAccountPanelProps) {
  const overTime = useAccountLine(account);
  const [picking, setPicking] = useState(false);
  const [startsWith, setStartsWith] = useState<number | null>(null);
  const hasTrades = hasPaperTrades(account);
  const waiting = account?.waiting ?? [];
  const [atOpen, others] = [waiting.filter(order => order.opens), waiting.filter(order => !order.opens)];
  const finished = (account?.finished ?? []).filter(order => order.stays || !opened.includes(order.id));
  // With an order in no total, what is free is not known, so no part of the bar would be right.
  const barKnown = waiting.every(order => order.setAside !== null);
  const shorts = account?.shorts ?? [];
  const missing = account?.positions.some(p => p.priceMissing) || shorts.some(short => short.priceMissing);
  const splitsUnread = account?.positions.some(p => p.splitsUnread) || shorts.some(short => short.splitsUnread);
  // Below nought the cash is what the page is about, and nothing new can be opened until they start again.
  const below = account?.belowNought;
  const stopWords = account && below !== undefined ? belowWords(onlyTheCash(account)) : null;
  const jumped = account?.closedShorts?.filter(short => short.jumped) ?? [];
  // Where the prices and the rate are from, and their day: on the page with the figures, not behind a press.
  const prices = account?.positions.some(p => !p.priceMissing) || shorts.some(short => !short.priceMissing) ? markSourceWords(account?.priceSessions ?? []) : null;
  const left = account?.notCounted;
  const cash = (amount: number) => cashText(amount, account?.currency);
  // To the cent, as drawn: a first trade moves the account by its fee alone.
  const worth = account ? (account.currency !== undefined ? moneyNamed(account.equity, account.currency) : `$${account.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`) : '...';
  const signed = (amount: number, digits = 0) => signedMoney(amount, digits, account?.currency);
  // Under the minimum the count is said and no rate. A reply from before the counts were kept still gives the wins
  // exactly, as its rate is made of fewer than 20 trades; it gives no count of losses, so no average loss is shown.
  const few = !!account && account.closedTrades > 0 && account.closedTrades < MIN_SAMPLE_FOR_CONFIDENCE;
  const won = account ? account.wins ?? Math.round((account.closedTrades * account.winRate) / 100) : 0;
  const gain = account ? account.equity - account.startingEquity : 0;
  const propose = <Action wide onClick={onPropose}><Plus aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />Propose a practice trade</Action>;
  // Fixed from the first pretend trade or order, as every result is counted from it (opening-amount.ts).
  const saved = account?.dataSource === 'persisted' && account.currency ? { amount: account.startingEquity, currency: account.currency } : null;
  const fixed = !!account && (hasTrades || account.fillCount > 0 || waiting.length > 0 || !!account.ordered);
  const start = onReload && saved && !fixed ? { ...saved, reload: onReload } : null;
  // Not the reader's own cash, so the page says why an account starts there.
  const usual = saved?.currency === 'USD' && saved.amount === DEFAULT_PAPER_STARTING_CASH ? OPENING.usual(saved.amount, saved.currency) : null;
  const opening = saved && fixed ? OPENING.started(saved.amount, saved.currency) : usual;
  // There is no account to show yet: saved cash can't be counted without its currency, so that is asked for first.
  if (account?.needsCurrency) return <CurrencyNotSet leftOut="Lyra needs your currency before it can open your practice account." />;
  // From 1024px the worth and its line lead the wider column, with what can be done and what is held beside them.
  return <div className={`grid grid-cols-[minmax(0,1fr)] gap-3 ${hasTrades || !account ? 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-[16px]' : ''}`}>
    <div className="min-w-0 space-y-3">
    {/* As drawn (practice-account-orders-v3.html), the figure sits on the page and not in a card. The tag above it says
        it is pretend money. While the account is read there is no figure yet: three dots, never a dash that could
        read as a value. */}
    <div className="px-1">
      <HeadlineFigure label={below === undefined ? 'Worth' : 'Practice cash'} value={left ? 'No total' : below === undefined ? worth : moneyNamed(below, account?.currency)} valueTone={below === undefined || left || below >= 0 ? undefined : 'down'}
        note={!account ? loading ? 'Reading your practice account…' : 'Could not read the practice account. Retrying…'
          : left ? `Lyra ${whyNoTotal(account)} right now, so nothing is added up.` : splitsUnread ? SPLITS_UNREAD_HELD : missing ? 'A price is missing. That position is valued at entry.' : hasTrades ? undefined : 'Nothing bought yet'}
        tone={left ? 'flat' : gain < 0 ? 'down' : gain > 0 ? 'up' : 'flat'}
        change={account && hasTrades && !missing && !left ? `${signed(gain, 2)} (${signedPct((gain / account.startingEquity) * 100)}) since you started` : undefined} />
    </div>
    {account && below !== undefined && stopWords && !left ? (
      <section aria-label="Below nought" className="terminal-panel space-y-3 rounded-panel p-4">
        <BelowNought cash={below} started={account.startingEquity} currency={account.currency ?? 'USD'} />
        {/* Nothing is owed any more once shares sold since have paid it. */}
        <Says bold={stopWords.lost[0]} lines={below < 0 ? stopWords.lost.slice(1) : []} />
      </section>
    ) : null}
    {prices || account?.rates?.length ? <div data-practice-source className="px-[4px] text-xs text-ink-3">
      {prices ? <p>{prices}</p> : null}
      {rateSourceWords(account?.rates).map(line => <p key={line}>{line}</p>)}
    </div> : null}
    {opening ? <p data-opening-cash className="px-1 text-small text-ink-3">{opening}</p> : null}
    {account && stale && <p role="status" className="px-1 text-sub text-ink-3">Lyra could not read your practice account just now, so these figures are from the last reading and a trade you just made or closed may not show yet.</p>}
    {account?.finishedNotRead && <p role="status" className="px-1 text-sub text-ink-3">Lyra could not read which pretend orders have ended just now.</p>}
    {account && hasTrades ? <AccountLineCard account={account} read={overTime.read} onAgain={() => { overTime.again(); void onReload?.(); }} /> : null}
    {!account && loading ? <section aria-hidden className="terminal-panel rounded-panel p-4"><LineOutline /></section> : null}
    </div>
    <div className={`min-w-0 space-y-3 ${hasTrades || !account ? 'lg:col-start-2 lg:row-span-2 lg:row-start-1' : ''}`}>
    {finished.length > 0 && <ListCard title="Pretend orders that ended">
      {finished.map(order => <PlainRow key={order.id} tall chevron lead={<TickerLogo symbol={order.symbol} size={20} />} name={order.symbol} second={finishedWords(order)} secondStrong={order.stays} onClick={() => onOpenOrder?.(order.id)} />)}
    </ListCard>}
    {account && (hasTrades || waiting.length > 0) && !left && barKnown && <WhereItSits free={freeCash(account)} shares={account.marketValue} waiting={account.setAside} behind={account.behindShorts} shorts={shorts.length} money={cash} />}
    {stopWords ? <>
      <Notice kind="caution" headline={stopWords.stopped.title} lines={stopWords.stopped.lines} />
      <Action wide onClick={onStartAgain}>Start again with pretend money</Action>
      <ListCard title="What happened">
        {jumped.map(short => <PlainRow key={short.id} tall chevron lead={<TickerLogo symbol={short.symbol} size={20} />} name={short.symbol} second={`Short, ${dayAndMonth(short.on)}`} value={short.made === null ? 'Not known' : signedMoney(short.made, 2, account?.currency)} tone={(short.made ?? 0) < 0 ? 'down' : 'flat'} onClick={() => onOpenShort?.(short.id)} />)}
      </ListCard>
    </> : account && !hasTrades && waiting.length === 0 ? (
      <section className="terminal-panel rounded-panel">
        <EmptyState icon={TrendingUp} group="practice" line="No pretend trades yet" action={propose} />
      </section>
    ) : propose}
    {start ? <>
      {startsWith === start.amount ? <DoneLine>{OPENING.done(start.amount, start.currency)}</DoneLine> : null}
      <ListCard label="What you start with">
        <PlainRow tall chevron name={OPENING.row.name} second={OPENING.row.second} onClick={() => setPicking(true)} />
      </ListCard>
      <OpeningAmountSheet open={picking} startsWith={start.amount} currency={start.currency} onClose={() => setPicking(false)}
        onChanged={async (amount) => { await start.reload(); setStartsWith(amount); setPicking(false); }} />
    </> : null}
    {account && (atOpen.length > 0 || (account.buysWait && below === undefined && (hasTrades || waiting.length > 0))) && <WaitingForOpen orders={atOpen} money={cash} onOpen={onOpenOrder} />}
    {others.length > 0 && <ListCard title="Pretend orders waiting">
      {others.map(order => <PlainRow key={order.id} tall chevron lead={<TickerLogo symbol={order.symbol} size={20} />} name={order.symbol} value={order.notChecked ? undefined : `Ends ${dayAndMonth(order.endsOn)}`} second={waitingWords(order)} secondStrong={order.notChecked} onClick={() => onOpenOrder?.(order.id)} />)}
    </ListCard>}
    {account ? saleAnswer : null}
    {account && <PracticePositions account={account} held={typeof overTime.read === 'string' ? {} : overTime.read.held} reading={overTime.read === 'reading'} closing={closing} onClosePosition={onClosePosition} />}
    {shorts.length > 0 && <ListCard title="Open shorts">
      {shorts.map(short => <ShortRow key={short.id} short={short} currency={account?.currency} onClick={() => onOpenShort?.(short.id)} />)}
    </ListCard>}
    {account?.last && <ListCard title="Before this">
      <PlainRow tall chevron={account.last.shortId !== null} name="Last account" second={account.last.lost ? lostWords(account.last.lost, amount => moneyNamed(amount, account.last!.currency)) : 'Kept to look back on'}
        value={moneyNamed(account.last.worth, account.last.currency)} tone={account.last.worth < 0 ? 'down' : 'flat'} valueNote={`Ended ${dayAndMonth(account.last.endedOn)}`} onClick={account.last.shortId === null ? undefined : () => onOpenShort?.(account.last!.shortId!)} />
    </ListCard>}
    {!account && loading ? <section aria-hidden className="terminal-panel rounded-panel p-4"><TilesOutline count={2} /></section> : null}
    </div>
    {/* Drawn only once there are trades: before that there is nothing to chart, close or alert on. */}
    {account && hasTrades && <ListCard label="Practice details">
      <>
        <OpeningRow name="Account over time" icon={BarChart3} group="practice">
          <p>{account.fillCount} fills · {account.dataSource === 'persisted' ? 'Saved' : 'Saved on this device'}</p>
          {left ? null : <KeyValueLine label="Started with" value={cash(account.startingEquity)} />}
          {usual ? <p className="text-sub text-ink-3">{usual}</p> : null}
          <KeyValueLine label="Invested" value={left ? 'No total' : cash(account.totalInvested)} />
          <KeyValueLine label="Unrealised" value={left ? 'No total' : splitsUnread ? 'Not known' : missing ? 'Price missing' : signed(account.unrealisedPnl, 2)} />
          {account.rates?.map(r => <KeyValueLine key={r.from} label={`${wholeMoneyNamed(1, r.from)} counted as`} value={`${r.rate.toFixed(4)} ${r.to}, ${dayMonth(r.session)}`} />)}
          <PaperAccountCharts positions={account.positions.filter(p => !p.notCounted)} totalMarketValue={account.marketValue} equityCurve={account.equityCurve} equityTo={account.equityTo} startingEquity={account.startingEquity} currency={account.currency} />
        </OpeningRow>
        {/* The same minimum as the track record: a rate or expectancy from a handful of closed trades would read as
            a result (2 wins of 2 is not 100%). Under it the count is said, "3 closed · 2 won", and nothing is
            averaged. Realised is a sum, not a rate. */}
        <OpeningRow name="Closed trades" icon={History} second={!account.closedTrades ? 'None yet'
          : account.closedTrades >= MIN_SAMPLE_FOR_CONFIDENCE ? `${account.closedTrades} closed · ${account.winRate}% won` : `${account.closedTrades} closed · ${won} won`}>
          <KeyValueLine label="Realised" value={left ? 'No total' : signed(account.realisedPnl, 2)} />
          {!!account.closedBeforeCurrencyCost && <p className="text-sub text-ink-3">{closedBeforeCurrencyCostWords(account.closedBeforeCurrencyCost, account.closedTrades)}</p>}
          {few && <p className="text-sub text-ink-3">Lyra shows a win rate, averages and expectancy after {MIN_SAMPLE_FOR_CONFIDENCE} closed trades.</p>}
          {!left && account.closedTrades >= MIN_SAMPLE_FOR_CONFIDENCE && <>
            <KeyValueLine label="Average win" value={signed(account.avgWin, 2)} />
            <KeyValueLine label="Average loss" value={signed(-account.avgLoss, 2)} />
            <KeyValueLine label="Expectancy" value={signed(account.expectancy, 2)} />
          </>}
        </OpeningRow>
      </>
      {children}
    </ListCard>}
  </div>;
}
