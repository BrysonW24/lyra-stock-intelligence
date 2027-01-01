'use client';

import { quoteWhen, quoteWhenWords } from '@/lib/price-as-of';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Terminal } from 'lucide-react';
import { Action, KeyValueLine, ListCard, Notice, Tag } from '@/components/ScreenKit';
import { OpeningRow, PageHeader, Sheet, TextField } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { CurrencyNotSet } from '@/components/CurrencyNotSet';
import { formatSignedPercent } from '@/lib/format';
import { orderPriceWords, soldAtOldPriceWords, type OrderPriceFrom } from '@/lib/mark-price';
import { wholeMoneyNamed } from '@/lib/money-named';
import { PaperAccountPanel, cashText, hasPaperTrades, sharePrice } from './PaperAccountPanel';
import { loadAi } from '@/lib/account';
import { practiceFetch } from '@/lib/practice-on-device';
import { PracticeOrder } from '@/components/practice/PracticeOrder';
import { PracticeTicket, type TicketStart } from '@/components/practice/PracticeTicket';
import { ShortView } from '@/components/practice/ShortView';
import { StartAgain } from '@/components/practice/StartAgain';
import { freeCash } from '@/lib/trading/waiting-orders';
import { PaperTickerInput } from './PaperTickerInput';
import { PracticeApprove, PracticeStopped, ReadLines } from './PracticeApprove';
import { levelOf, levelWrong } from '@/components/practice/level';
import { Insight } from '@/components/Insight';
import { HowItWorksPanel } from './HowItWorksPanel';
import { readinessWords } from './readiness-words';
import { alertsLine, FlagsPanel, type Alerts } from './FlagsPanel';
import { CliPanel } from './CliPanel';
import type { PaperBotStart } from '@/lib/trading/paper-bot-link';
import type { PracticeFormStart } from '@/lib/trading/practice-form';
import { runErrorText, type Account, type Action as PaperAction, type BotRun, type CliEntry, type Flag, type Intent, type MarketQuote } from './paper-bot-types';

/**
 * Paper Bot - the human-in-the-loop surface for the deterministic, paper-only spine.
 * propose (AI verdict -> deterministic intent -> risk gate) -> approve -> execute (simulated fill).
 * No live trading buttons exist. AI explains; the user approves; deterministic code fills on paper.
 * A "how it works" explainer makes the pipeline legible; a paper-account panel makes it analysable.
 */
/**
 * What a reader who is not signed in is told before a paper fill, on a site with accounts. A fill is
 * saved to an account, so theirs is saved nowhere and the account reads as it did. Said before the
 * tap that approves it, not found out afterwards from an account that is still empty.
 */
const NOT_SAVED = {
  headline: 'You are not signed in.',
  lines: ['A practice fill is saved to an account.', 'A fill made now is not saved, and the practice account does not change.'],
  link: { label: 'Sign in', href: '/auth/login' },
};

/** The account itself, for a reader whose sign-in has ended. A visitor who never signed in is told `VISITOR` instead. */
const SIGNED_OUT = {
  headline: 'You are signed out.',
  link: { label: 'Sign in', href: '/auth/login' },
};
/** The account itself, for a visitor: the starting money on it is nobody's. */
const VISITOR = {
  headline: 'You are not signed in.',
  lines: ['This is an example practice account.', 'Sign in to keep a pretend trade.'],
  link: { label: 'Sign in', href: '/auth/login' },
};
/** Under the 15 seconds between reads, and over the server's own limit of eight. */
const READ_LIMIT_MS = 14_000;

/** The same, where a fill is typed and not tapped. */
const CLI_NOT_SAVED = 'You are not signed in, so a fill made here is not saved.';

const OPENED = 'lyra.practiceOrdersOpened';
/** The finished orders this browser has opened. They leave the account's list; what became of them is kept in the account. */
function openedOrders(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(OPENED) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
function keepOpened(id: string): string[] {
  const kept = [...openedOrders().filter((one) => one !== id), id].slice(-50);
  try {
    localStorage.setItem(OPENED, JSON.stringify(kept));
  } catch {
    // With no room to keep it the row stays, and says the same again.
  }
  return kept;
}

/** Where a practice order's price is from and whose rates its costs are: on the page from the review until the fill is closed. */
function OrderSource({ from }: { from: OrderPriceFrom | null }) {
  return (
    <div data-order-source className="text-xs text-ink-3">
      {from && <p>{orderPriceWords(from)}</p>}
      <p>Fee and costs: Lyra&apos;s own practice rates</p>
    </div>
  );
}

export function PaperBotView({ isTour, guest = false, start }: {
  isTour?: boolean;
  /**
   * The company and shares the page's address named (src/lib/trading/paper-bot-link.ts). The draft opens on them and
   * that is all: nothing is proposed until the person presses it. Read once, when the page opens.
   */
  start?: PaperBotStart & Partial<Pick<PracticeFormStart, 'cameFrom' | 'noneFit'>>;
  /** Nobody is signed in on a site with accounts: position alerts are kept per account, so they are not asked for. */
  guest?: boolean;
}) {
  const [symbol, setSymbol] = useState(start?.symbol ?? 'NVDA');
  const [quantityInput, setQuantityInput] = useState(String(start?.quantity ?? 10));
  // The paper intent builder executes whole shares.
  const parsedQuantity = Number(quantityInput);
  const quantity = /^\d+$/.test(quantityInput.trim()) && Number.isSafeInteger(parsedQuantity) && parsedQuantity > 0
    ? parsedQuantity
    : null;
  const quantityError = quantity === null ? 'Enter a whole number of shares greater than zero.' : undefined;
  // The reader's own stop, for the loss shown before they approve. It is kept with its ticker, so it is never used for another share.
  const [typedStop, setTypedStop] = useState({ symbol: '', price: '' });
  const stop = typedStop.symbol === symbol ? typedStop.price : '';
  const [reviewedPrice, setReviewedPrice] = useState<OrderPriceFrom | null>(null);
  const [liveQuote, setLiveQuote] = useState<MarketQuote | null>(null);
  const [tour, setTour] = useState(false);
  const [form, setForm] = useState(Boolean(start));
  /** "Propose a practice trade" opens the ticket, which asks no AI. The form is for the tour and for a link that names a company. */
  const [ticket, setTicket] = useState<TicketStart | boolean>(false);
  /** The waiting or finished order whose own screen is up. */
  const [order, setOrder] = useState<string | null>(null);
  /** The pretend short whose own screen is up, open or over. */
  const [short, setShort] = useState<string | null>(null);
  const [startingAgain, setStartingAgain] = useState(false);
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => setOpened(openedOrders()), []);
  const [loading, setLoading] = useState(true);
  /** The last read of the account failed: the figures on screen are an earlier reading. */
  const [stale, setStale] = useState(false);
  /** The last read of the account said nobody is signed in. */
  const [signedOut, setSignedOut] = useState(false);
  const [closeError, setCloseError] = useState('');
  // What a sale at an old price sold, and the day its price is from.
  const [soldOld, setSoldOld] = useState('');
  // The sheet a sale is made in closes over the positions, so its answer is brought into view there.
  const saleAnswer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (closeError || soldOld) saleAnswer.current?.scrollIntoView?.({ block: 'nearest' });
  }, [closeError, soldOld]);
  const [details, setDetails] = useState(false);
  const [attempt, setAttempt] = useState(false);
  const [run, setRun] = useState<BotRun | null>(null);
  const [intent, setIntent] = useState<Intent | null>(null);
  // Server-signed capability from propose/approve; sent back so the server can verify the gate.
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<PaperAction | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [showHow, setShowHow] = useState(false);
  // The sheet offers the command line until the account has a trade. A fill typed there gives it its
  // first, and the row used to leave the sheet with the reply in it. Once a command has been run in the
  // sheet its row stays until the sheet is closed, and the page holds its own back so there is one.
  const [typedInSheet, setTypedInSheet] = useState(false);
  useEffect(() => {
    if (!showHow) setTypedInSheet(false);
  }, [showHow]);
  const [flags, setFlags] = useState<Alerts>(guest ? 'signed-out' : 'checking');
  const [channels, setChannels] = useState<string[]>([]);
  const [cliLog, setCliLog] = useState<CliEntry[]>([]);
  const [cliInput, setCliInput] = useState('');
  const [cliBusy, setCliBusy] = useState(false);
  // The typed draft waiting for approval, signed by the server. It lives in this page and nowhere else.
  const cliDraft = useRef<unknown>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const cliEndRef = useRef<HTMLDivElement>(null);

  const loadAccount = useCallback(async () => {
    try {
      const res = await practiceFetch('/api/trading/paper-account', { signal: AbortSignal.timeout(READ_LIMIT_MS) });
      if (res.ok) {
        const read = (await res.json()) as Account;
        setSignedOut(read.signedOut === true);
        // Signed out is answered with the starting money. It never takes the place of the reader's own figures.
        setAccount((shown) => (read.signedOut && shown && !shown.signedOut ? shown : read));
      }
      // A failed read keeps the last reading on screen, and the page says that is what it is.
      setStale(!res.ok);
    } catch {
      setStale(true);
    } finally {
      setLoading(false);
    }
  }, []);

  // Set once the alerts read says nobody is signed in, so the page stops asking.
  const noAlerts = useRef(guest);
  const loadNotifications = useCallback(async () => {
    if (noAlerts.current) return;
    // A missed read leaves the last good list in place. With none yet, it says so and never that there are none.
    const missed = (was: Alerts): Alerts => (typeof was === 'string' ? 'failed' : was);
    try {
      const res = await practiceFetch('/api/trading/notifications', { signal: AbortSignal.timeout(READ_LIMIT_MS) });
      if (res.status === 401) {
        noAlerts.current = true;
        setFlags('signed-out');
        return;
      }
      if (!res.ok) setFlags(missed);
      if (res.ok) {
        const d = (await res.json()) as { flags?: Flag[]; channels?: string[] };
        setFlags(Array.isArray(d.flags) ? d.flags : missed);
        setChannels(d.channels ?? []);
      }
    } catch {
      setFlags(missed);
    }
  }, []);

  // Read the account and flags every 15 seconds while the page is on screen. A hidden tab asks nothing, and asks
  // once when it is looked at again if a turn was missed.
  useEffect(() => {
    let missed = false;
    const read = () => {
      missed = false;
      loadAccount();
      loadNotifications();
    };
    const turn = () => {
      if (document.visibilityState === 'hidden') missed = true;
      else read();
    };
    const seen = () => {
      if (missed && document.visibilityState === 'visible') read();
    };
    read();
    const id = setInterval(turn, 15000);
    document.addEventListener('visibilitychange', seen);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [loadAccount, loadNotifications]);

  // Follow the newest answer once a command has run. The command line sits in the page inside a closed
  // row, so scrolling on load would pull the page down to it.
  useEffect(() => {
    if (cliLog.length) cliEndRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [cliLog]);

  useEffect(() => {
    if (isTour && localStorage.getItem('lyra.paperTourDismissed') !== 'true') {
      setSymbol('AAPL');
      setTour(true);
      setForm(true);
    }
  }, [isTour]);

  async function closePosition(symbol: string) {
    if (closing) return;
    setClosing(symbol);
    setCloseError('');
    setSoldOld('');
    try {
      const ai = loadAi();
      const result = await practiceFetch('/api/trading/paper-bot/command', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ line: `close ${symbol}`, ai: { provider: ai.provider, apiKey: ai.apiKey, model: ai.model } }),
      });
      const reply = result.ok ? await result.json() : null;
      if (!reply?.ok) setCloseError('Could not close that practice position. Check the account before trying again.');
      // Said only for a sale at an old price, with the day the server sold it at.
      else if (typeof reply.sold?.symbol === 'string' && typeof reply.sold.quantity === 'number' && typeof reply.sold.oldPriceDay === 'string') setSoldOld(soldAtOldPriceWords(reply.sold));
    } catch {
      setCloseError('Connection lost. Check the practice account before trying again.');
    } finally {
      setClosing(null);
      loadAccount();
      loadNotifications();
    }
  }

  async function runCli(line: string) {
    const cmd = line.trim();
    if (!cmd || cliBusy) return;
    if (showHow) setTypedInSheet(true);
    setCliBusy(true);
    setCliInput('');
    try {
      const ai = loadAi();
      const res = await practiceFetch('/api/trading/paper-bot/command', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ line: cmd, draft: cliDraft.current ?? undefined, ai: { provider: ai.provider, apiKey: ai.apiKey, model: ai.model } }),
      });
      const data = (await res.json()) as { ok: boolean; lines: string[]; draft?: unknown };
      if (data.draft !== undefined) cliDraft.current = data.draft;
      setCliLog((prev) => [...prev.slice(-30), { cmd, ok: data.ok, lines: data.lines ?? [] }]);
    } catch {
      setCliLog((prev) => [...prev.slice(-30), { cmd, ok: false, lines: ['network error'] }]);
    } finally {
      setCliBusy(false);
      loadAccount();
      loadNotifications();
    }
  }

  async function call(action: PaperAction, body: Record<string, unknown>) {
    setBusy(action);
    try {
      const res = await practiceFetch('/api/trading/paper-bot', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, tour, ...body }),
      });
      return (await res.json()) as BotRun;
    } catch {
      // Use the state at approval. A later account refresh cannot tell us if the fill went through.
      if (action !== 'execute') return { ok: false, reason: 'network' } as BotRun;
      const reason = tour ? 'example_unconfirmed' : guest || signedOut ? 'guest_unconfirmed' : 'fill_unconfirmed';
      return { ok: false, reason } as BotRun;
    } finally {
      setBusy(null);
    }
  }

  function resetProposal() {
    setRun(null);
    setReviewedPrice(null);
    setToken(null);
    setIntent(null);
    setAttempt(false);
    setLiveQuote(null);
  }

  function exit() {
    if (busy) return;
    if (tour) localStorage.setItem('lyra.paperTourDismissed', 'true');
    setForm(false);
    setTour(false);
    setTypedStop({ symbol: '', price: '' });
    resetProposal();
  }

  // With no price read yet only the number itself can be wrong: the server checks it against the price.
  const stopWrong = tour ? undefined : levelWrong(stop, liveQuote?.price ?? Infinity, 'stop');
  const stopTooHigh = liveQuote?.price != null && (levelOf(stop) ?? 0) >= liveQuote.price;
  async function propose() {
    if (quantity === null || !symbol.trim() || busy || stopWrong) return;
    const ai = loadAi();
    const stopPrice = tour ? null : levelOf(stop);
    const r = await call('propose', { symbol: symbol.trim().toUpperCase(), quantity, ...(stopPrice === null ? {} : { stopPrice }),
      ai: tour ? undefined : { provider: ai.provider, apiKey: ai.apiKey, model: ai.model } });
    setRun(r);
    setReviewedPrice(r.price ?? null);
    setIntent(r.intent ?? null);
    setToken(r.token ?? null);
  }

  // A tap is consent to this exact proposal. Keep both signed server checks in sequence.
  const canApprove = !!token && run?.status === 'proposed' && intent?.status === 'pending_approval' && run.report?.passed === true;
  async function approveFill() {
    if (!intent || !canApprove || busy || attempt) return;
    setAttempt(true);
    const approved = await call('approve', { intent, token });
    if (!approved.ok || approved.intent?.status !== 'approved' || !approved.token) {
      setRun({ ok: false, reason: approved.reason ?? 'The proposal could not be approved. Review it again.' });
      return;
    }
    // The idea is the link's only while the order is for the company the link named.
    const cameFrom = (approved.intent.symbol === start?.symbol && start.cameFrom) || 'own_idea';
    const filled = await call('execute', { intent: approved.intent, token: approved.token, ...(tour ? {} : { idea: { cameFrom } }) });
    // Nothing is bought until the market opens, so the order's own screen says what waits.
    if (filled.waits) {
      setForm(false);
      resetProposal();
      setOrder(filled.waits.id);
      void loadAccount();
      return;
    }
    setRun(filled);
    setToken(null);
    if (!tour) {
      await loadAccount();
      await loadNotifications();
    }
  }

  // The page knows at first paint (guest); the account reading says it too, in case the page could not tell.
  const unsaved = !tour && (guest || signedOut);
  const ended = signedOut && !guest;
  // The starting money of an account nobody is signed in to is not this reader's, so it is not drawn.
  const notTheirs = ended && account?.signedOut === true;
  /** Not even one share of the company the link named fits. It says nothing of another one typed over it. */
  const noneFit = !tour && symbol === start?.symbol ? start.noneFit : undefined;
  const estimate = liveQuote?.price && quantity ? liveQuote.price * quantity : null;
  // With a share in no total, or a sale whose result is not known, what is free is not known.
  const free = account && !account.notCounted ? freeCash(account) : null;
  // Signed in with no currency saved: there is no account to buy in until it is set.
  const needsCurrency = !tour && account?.needsCurrency === true;
  // An order in another currency than the account's is not set against its cash.
  const orderCurrency = liveQuote?.currency ?? undefined;
  const sameCurrency = account?.currency ? orderCurrency === account.currency : !orderCurrency || orderCurrency === 'USD';
  const quoted = (amount: number) => (orderCurrency ? wholeMoneyNamed(amount, orderCurrency) : cashText(amount));
  // The fill reads the scan again, so its own price is named; without one it was filled at the price that was reviewed.
  const priceFrom = run?.price ?? reviewedPrice;
  const filled = run?.status === 'paper_executed' && !!run.fill;
  const error = run && (!run.ok || run.status === 'error');
  const verdict = run?.verdict;
  const gate = run?.report;

  /** An example trade with made-up answers, which needs no account. */
  const startTour = () => {
    setShowHow(false);
    setTicket(false);
    setTour(true);
    setSymbol('AAPL');
    setQuantityInput('10');
    setForm(true);
  };
  // Closing it reads the account again, since a trade may have been bought.
  const closeTicket = () => {
    setTicket(false);
    void loadAccount();
  };
  const openOrder = (id: string) => {
    setTicket(false);
    setOrder(id);
    // Only an order that is over leaves the list once it has been looked at. One still waiting stays until it ends.
    if (account?.finished?.some((one) => one.id === id)) setOpened(keepOpened(id));
  };
  const closeOrder = () => {
    setOrder(null);
    void loadAccount();
  };
  const openShort = (id: string) => {
    setTicket(false);
    setShort(id);
  };
  /** Back to the account, read again: a short bought back or a new account changes all of it. */
  const backToAccount = () => {
    setShort(null);
    setStartingAgain(false);
    void loadAccount();
  };
  if (short) return <div className="mx-auto max-w-xl pb-8"><ShortView key={short} id={short} onClose={backToAccount} /></div>;
  if (startingAgain) return <div className="mx-auto max-w-xl pb-8"><StartAgain onClose={backToAccount} onStarted={backToAccount} /></div>;
  if (order) {
    return <div data-follows-text className="mx-auto max-w-xl pb-8 lg:has-[[data-open-bought]]:max-w-[1160px]"><PracticeOrder key={order} id={order} onClose={closeOrder} onAgain={(start) => { setOrder(null); setTicket(start); void loadAccount(); }} /></div>;
  }
  if (ticket) return <div data-follows-text className="mx-auto max-w-xl pb-8"><PracticeTicket start={ticket === true ? undefined : ticket} held={account?.positions} onPlaced={openOrder} onShorted={account?.shortsKept ? openShort : undefined} onClose={closeTicket} onExample={startTour} signedOut={unsaved} needsCurrency={needsCurrency} /></div>;

  // The account takes the width of a laptop once it has something for two columns. An order stays one narrow column.
  const wide = !form && !guest && !notTheirs && !needsCurrency && (!account || hasPaperTrades(account));
  return <div data-follows-text className={`mx-auto max-w-xl space-y-3 pb-8 ${wide ? 'lg:max-w-[1160px]' : ''}`}>
    <PageHeader title={form ? 'Practice trade' : 'Practice account'} onBack={form ? exit : undefined} />
    <p className="flex flex-wrap gap-[8px] px-1"><Tag>Pretend money</Tag>{form && start?.fromAsk && symbol === start.symbol ? <Tag kind="plain">From Ask</Tag> : null}</p>
    {form ? <>
      {tour && <Notice headline="Practice tour." lines={["The price and checks are examples.", "No fill is saved."]} />}
      {unsaved && <Notice kind="caution" headline={NOT_SAVED.headline} lines={NOT_SAVED.lines} link={NOT_SAVED.link} />}
      {needsCurrency && <CurrencyNotSet leftOut="Lyra needs your currency before it can open your practice account." />}
      {!run && !needsCurrency && <section className="terminal-panel space-y-3 rounded-panel p-4">
        <fieldset disabled={!!busy}>
          <PaperTickerInput symbol={symbol} quantity={quantity} quantityInput={quantityInput} quantityError={quantityError}
            onSymbolChange={setSymbol} onQuantityChange={setQuantityInput} onQuoteResolved={setLiveQuote} />
          {!tour && <TextField compact label={`Stop${liveQuote?.currency === 'USD' ? ' (US$)' : liveQuote?.currency === 'AUD' ? ' (A$)' : ''}, optional`} inputMode="decimal" value={stop} onChange={(price) => setTypedStop({ symbol, price })} placeholder="None" error={stopWrong && stopTooHigh ? <Sentences plain headline="That stop is not below the price." lines={[`A stop has to be under ${sharePrice(liveQuote!.price!, liveQuote!.currency)}.`]} /> : stopWrong} hint="For this check only: nothing is sold there and no alert is sent." />}
        </fieldset>
        {!tour && liveQuote && <p className="text-sub text-ink-2">{liveQuote.symbol} · {liveQuote.name} · {liveQuote.price == null ? 'Price unavailable' : sharePrice(liveQuote.price, liveQuote.currency)}
          {liveQuote.changePercent != null && ` (${formatSignedPercent(liveQuote.changePercent, 2)})`}
          {liveQuote.price != null && ` ${quoteWhenWords(quoteWhen({ symbol: liveQuote.symbol, asOf: liveQuote.asOf, sessionDate: liveQuote.sessionDate }))}${liveQuote.source ? `, ${liveQuote.source}` : ''}`}</p>}
        {!tour && estimate !== null && <p className="text-sub">About {quoted(estimate)}. {free !== null && sameCurrency &&
          (estimate > free ? 'More than your cash.' : `Cash after: ${cashText(free - estimate, account?.currency)} before fees.`)}</p>}
        {noneFit && <Notice kind="caution" headline={`Not even one share of ${symbol} fits.`} lines={[noneFit, 'Type another ticker to try a different company.']} />}
        <Action block disabled={!!busy || !quantity || !symbol.trim() || !!stopWrong || !!noneFit} onClick={propose}>{busy ? 'Checking…' : 'Review practice trade'}</Action>
      </section>}
      <div role="status" aria-live="polite" className="space-y-3">
        {error && (run.reason === 'fill_unconfirmed'
          ? <Notice kind="trouble" headline="Practice fill unconfirmed." lines={['Check the practice account before trying again.']} />
          : run.reason === 'example_unconfirmed' || run.reason === 'guest_unconfirmed'
            ? <Notice kind="trouble" headline={run.reason === 'example_unconfirmed' ? 'Could not show the example fill.' : 'Could not show the practice fill.'} lines={['Nothing was saved.', 'Check your connection and try again.']} />
            : run.reason === 'network'
              ? <Notice kind="trouble" headline={attempt ? 'Could not confirm approval.' : 'Could not review this practice trade.'} lines={['Check your connection and try again.']} />
              : <Notice kind="trouble" headline="Could not run." lines={[runErrorText(run.reason)]} />)}
        {filled && run?.fill && <section className="terminal-panel space-y-1 rounded-panel p-4">
          <h2 className="text-title font-bold">{tour ? 'Example fill' : 'Practice trade filled'}</h2>
          <p>{run.fill.side} {run.fill.quantity} {run.fill.symbol} at {sharePrice(run.fill.fillPrice, run.fill.currency)}</p>
          <p className="text-sub text-ink-3">Fee {sharePrice(run.fill.simulatedFee, run.fill.currency)}{run.fill.currencyCost ? ` · Currency cost ${sharePrice(run.fill.currencyCost, run.fill.currency)}` : ''} · Slippage {sharePrice(run.fill.simulatedSlippage, run.fill.currency)}</p>
          {!tour && <OrderSource from={priceFrom} />}
          {tour && <p>This fill is only a walkthrough. Your practice account has not changed.</p>}
          {unsaved && <p>This fill was not saved, and the practice account has not changed.</p>}
        </section>}
        {run && !error && !filled && <>
          <section className="terminal-panel rounded-panel p-4">
            <strong>{intent ? `${intent.side === 'sell' ? 'Sell' : 'Buy'} ${intent.quantity} ${intent.symbol}` : `${symbol} · ${quantity} shares`}</strong>
            {run.each && <p className="text-sub">{sharePrice(run.each.price, run.each.currency)} each</p>}
            {intent && <p className="text-sub text-ink-2">About {quoted(intent.notionalValue)}. {free !== null && !tour && sameCurrency && (intent.notionalValue > free ? 'More than your cash.' : `Cash after: ${cashText(free-intent.notionalValue, account?.currency)} before fees.`)}</p>}
            {run.costs && <div className="mt-2 text-sub">
              <KeyValueLine label="Brokerage" value={sharePrice(run.costs.simulatedFee, run.costs.currency)} />
              {run.costs.currencyCost ? <KeyValueLine label="Currency cost" value={sharePrice(run.costs.currencyCost, run.costs.currency)} />
                : run.costs.currencyCost === null && <KeyValueLine label="Currency cost" value="Not counted" />}
            </div>}
            {run.costs?.currencyCost ? <p className="text-sub text-ink-3">This share is in another currency than your account, so you pay to change money.</p>
              : run.costs?.currencyCost === null && <p className="text-sub text-ink-3">This practice account has no currency set, so Lyra can&apos;t tell if money is changed.</p>}
            {!tour && intent && <OrderSource from={priceFrom} />}
          </section>
          {canApprove ? <PracticeApprove run={run} symbol={symbol} tour={tour} unsaved={unsaved} onAddStop={busy || attempt ? undefined : resetProposal} /> : intent && gate?.blocking?.length ? <PracticeStopped run={run} free={!tour && sameCurrency ? free : null} money={quoted} /> : <ListCard label="Practice trade checks">
            <OpeningRow name="1 · Lyra’s read" second={readinessWords(verdict?.readiness)}>
              {verdict?.confidence != null && <p>Confidence {Math.round(verdict.confidence * 100)}%</p>}
              <ReadLines verdict={verdict} />
            </OpeningRow>
            <OpeningRow name="2 · Order built by code" second={intent ? `${intent.side} ${intent.quantity} ${intent.symbol} with pretend money` : 'No order was built'}>
              {intent?.aiExplanation ?? 'The AI explains the evidence. It cannot write an order.'}
            </OpeningRow>
            <OpeningRow name={gate ? gate.passed ? '3 · Risk check passed' : '3 · Risk check stopped it' : '3 · Risk check unavailable'}
              second={gate?.blocking?.[0]?.label ?? gate?.warnings?.[0]?.label ?? (gate?.passed ? 'No blocking checks' : 'Insufficient evidence')}>
              {[...gate?.blocking ?? [], ...gate?.warnings ?? []].map(c => <p key={c.id}>{c.label} {c.detail}</p>)}
              <p>The server checks the order again before a practice fill.</p>
            </OpeningRow>
            <li className="py-3"><strong>4 · Blocked</strong>
              <p className="text-sub text-ink-3">{gate?.blocking?.[0]?.detail ?? verdict?.missingEvidence?.[0] ?? 'No eligible practice order to approve.'}</p></li>
          </ListCard>}
        </>}
      </div>
      {run && (canApprove || filled ? <Action block onClick={filled ? exit : approveFill} disabled={!!busy || (!filled && attempt)}>
        {filled ? 'Done' : busy ? 'Checking…' : 'Approve practice fill'}</Action> :
        <Action block onClick={resetProposal}>Change the order</Action>)}
      {!filled && <Action block quiet onClick={exit} disabled={!!busy}>Cancel</Action>}
    </> : <>
      {guest && <Notice headline={VISITOR.headline} lines={VISITOR.lines} link={VISITOR.link} />}
      {ended && <Notice kind="caution" headline={SIGNED_OUT.headline} lines={[notTheirs ? 'Sign in to see your practice account.' : 'These figures are from the last reading.']} link={SIGNED_OUT.link} />}
      {notTheirs ? <Action wide onClick={() => setTicket(true)}>Propose a practice trade</Action> : <PaperAccountPanel account={account} loading={loading} stale={stale} onPropose={() => setTicket(true)} onOpenOrder={openOrder} onOpenShort={openShort} onStartAgain={() => setStartingAgain(true)} onReload={loadAccount} opened={opened} closing={closing}
        saleAnswer={closeError || soldOld ? <div ref={saleAnswer} className="scroll-mb-[96px] scroll-mt-[76px]">{closeError ? <Notice kind="trouble" headline={closeError} /> : <Notice kind="good" headline={soldOld} />}</div> : undefined} onClosePosition={closePosition}>
        <OpeningRow name="Practice alerts" icon={Bell} group="practice" second={alertsLine(flags)}>
          <FlagsPanel flags={flags} channels={channels} />
        </OpeningRow>
        {!typedInSheet && (
        <OpeningRow name="Command line" icon={Terminal} group="practice" second="For people who type commands">
          <CliPanel log={cliLog} input={cliInput} onInputChange={setCliInput} busy={cliBusy} onRun={runCli} endRef={cliEndRef} note={unsaved ? CLI_NOT_SAVED : undefined} />
        </OpeningRow>
        )}
      </PaperAccountPanel>}
    </>}
    <p className="text-center text-xs text-ink-3">No real money and no real order.{' '}
      <button className="min-h-[44px] text-blue-info underline" type="button" onClick={() => setShowHow(true)}>How it works</button></p>
    <Sheet open={showHow} title="How it works" onClose={() => setShowHow(false)}>
      <div className="space-y-3">
        <HowItWorksPanel open={details} onToggle={() => setDetails(v => !v)} />
        {!form && <Action block quiet onClick={startTour}>Restart tour</Action>}
        {/* The page draws the command line only once there are trades. Before that it is here, one tap deeper. */}
        {!form && (!hasPaperTrades(account) || typedInSheet) && <ListCard label="More ways in">
          <OpeningRow name="Command line" icon={Terminal} group="practice" second="For people who type commands">
            <CliPanel log={cliLog} input={cliInput} onInputChange={setCliInput} busy={cliBusy} onRun={runCli} endRef={cliEndRef} note={unsaved ? CLI_NOT_SAVED : undefined} />
          </OpeningRow>
        </ListCard>}
        <Insight />
      </div>
    </Sheet>
  </div>;
}
