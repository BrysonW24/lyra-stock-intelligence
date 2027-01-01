'use client';

import { priceDaysWords, priceSources, priceStampOf, sharedCloseDay, type PriceStamp } from '@/lib/price-as-of';
import { useEffect, useId, useState, useMemo, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { changesMoney, tradeCurrency } from '@/lib/symbols';
import type { PortfolioHolding, SignalRow } from '@/types/scanner';
import {
  calculateScenarioOutcomes,
  calculateCompoundingProjection,
  calculateWinRate,
  fullSimulationAnalysis,
  type TradeInputs,
} from '@/lib/simulation';
import { currencySign, formatNumber, formatPercent, formatSharePrice, formatWholeMoney, toneClass } from '@/lib/format';
import { dayInWords, localDayIso } from '@/lib/local-day';
import { buildLocalPortfolioHoldings } from '@/lib/local-dashboard';
import { addMonths } from '@/lib/goal';
import { monthWords } from '@/lib/goal-chart';
import { EmptyState, HeadlineFigure, ICON, Notice, SourceLine, Tag, TextAction } from '@/components/ScreenKit';
import { CurrencyNotSet } from '@/components/CurrencyNotSet';
import { MoveBars } from '@/components/ScreenKitCharts';
import { OpeningRow, PageHeader, SpanSwitch } from '@/components/ScreenKitForms';
import { PlanLine, RangeBar } from '@/components/ScreenKitPlan';
import { PriceChart } from '@/components/ScreenKitPrice';
import { priceMarks } from '@/components/tickers/candles';
import { useSoloQuotes } from '@/lib/use-solo-quotes';
import { readMeasuredWinRate, type MeasuredWinRate } from '@/lib/measured-win-rate';
import type { WhatIfStart } from '@/lib/trading/paper-bot-link';
import {
  loadLocalHoldings,
  PORTFOLIO_CHANGED_EVENT,
} from '@/lib/local-portfolio';
import {
  loadOnboardingSummary,
  ONBOARDING_SUMMARY_CHANGED_EVENT,
} from '@/lib/onboarding-summary';

interface SimulationLabProps {
  portfolio: PortfolioHolding[];
  signals: SignalRow[];
  soloMode?: boolean;
  /** The currency the signed-in reader saved; null when none is saved, left out when nobody is signed in. Never assumed to be US dollars. */
  baseCurrency?: string | null;
  /** The company the page's address named. It opens on that one, with its price where that is in the reader's currency. */
  start?: WhatIfStart;
}

/** An amount in its currency, or a plain number when the reader has saved none. */
const money = (value: number, currency: string) => (currency ? formatSharePrice(value, currency) : formatNumber(value));

/** The name the page opens on when the reader holds none it can price. */
const EXAMPLE_TICKER = 'AMD';

/** A name's price, in the reader's currency only: 0 when there is none, it is in another, or none is saved. */
function priceIn(currency: string, symbol: string, signals: SignalRow[], holdings: PortfolioHolding[]): number {
  const held = holdings.find((h) => h.symbol === symbol);
  if (currency === '' || tradeCurrency(symbol, held?.currency) !== currency) return 0;
  const price = signals.find((signal) => signal.symbol === symbol)?.close || held?.currentPrice || 0;
  return price > 0 ? price : 0;
}

const CURRENCY_NAMES: Record<string, string> = {
  USD: 'US dollars', AUD: 'Australian dollars', NZD: 'New Zealand dollars', GBP: 'British pounds', EUR: 'euros', CAD: 'Canadian dollars',
};

/**
 * What the reader's win rate is set beside (row 433, V4-063): Track Record's own figure, that there is none yet, or
 * that it could not be read (undefined: still being read, when only a guess better than even is noted). Nothing is said of a guess at or under what was measured.
 */
export function winRateNote(assumed: number, measured: MeasuredWinRate | null | undefined): string[] | null {
  const yours = `${assumed}% is your assumption.`;
  if (measured === undefined) return assumed > 50 ? [yours, 'Reading what Track Record measured...'] : null;
  if (!measured) return [yours, 'Track Record could not be read, so there is nothing measured to set it beside.'];
  if (measured.kind === 'none') {
    const few = measured.count > 0 ? ` (${measured.count} so far, too few to read)` : '';
    return [yours, `Track Record has no measured rate yet${few}, so there is nothing to set it beside.`];
  }
  if (assumed <= measured.ratePct) return null;
  return [
    yours,
    `Track Record: ${measured.ratePct}% of ${measured.count.toLocaleString('en-US')} strong setups were above costs after 20 days.`,
    Number.isFinite(Date.parse(measured.measuredAt ?? '')) ? `Measured ${dayInWords(localDayIso(new Date(measured.measuredAt!)))}.` : 'The day it was measured is not known.',
    'A higher figure makes the projection look better than anything measured.',
  ];
}
/** Said against THIS trade's stop and target, never the scenario's own wording: "at" only where the move is the trade's. */
export function scenarioWords(move: number, stopPct: number, targetPct: number): string {
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  if (targetPct > 0 && move >= targetPct) return same(move, targetPct) ? 'at the target' : 'past the target';
  if (stopPct > 0 && move <= -stopPct) return same(move, -stopPct) ? 'at the stop' : 'past the stop';
  // Nothing to be between: no stop or target set says nothing rather than a vague "between them".
  if (stopPct > 0 && targetPct > 0) return 'between them';
  if (targetPct > 0) return 'short of the target';
  if (stopPct > 0) return 'above the stop';
  return '';
}
/**
 * How an outcome ends, in the card's second line, as practice-simulation-b-v3.html draws it ("The bear case ends at
 * your stop"). A stop sells, so an outcome at or past it loses what the stop loses. One past the target is drawn at
 * its own figure, so it says it is a trade still held. Null for an outcome that reaches neither.
 */
export function outcomeEnd(name: string, move: number, stopPct: number, targetPct: number): string | null {
  const words = scenarioWords(move, stopPct, targetPct);
  if (words.endsWith('the stop') && words !== 'above the stop') return `The ${name} case ends at your stop`;
  return words === 'past the target' ? `The ${name} case is held past your target` : null;
}
/** A move as drawn: "+25%", "0%", "-12%", with no trailing zeros. */
const signedMove = (move: number) => `${move > 0 ? '+' : ''}${Number(move.toFixed(2))}%`;

/** Fifty years. Every month is worked out and drawn, and far past this the page could not hold them. */
const MOST_MONTHS = 600;

function ScenarioNumber({ value, onAccept, labelId, min, max, whole = false, emptyAtZero = false }: {
  labelId: string;
  value: number;
  onAccept: (value: number) => void;
  min?: number;
  max?: number;
  whole?: boolean;
  /** 0 means "none yet": the box is empty rather than showing a price of 0. */
  emptyAtZero?: boolean;
}) {
  const hintId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  // A stored close can carry float noise (432.2000005449219): the box shows it as a person would type it.
  const shown = emptyAtZero && value === 0 ? '' : String(Number(value.toFixed(4)));
  const text = draft ?? shown;
  const number = Number(text);
  const range = max !== undefined ? `from ${min} to ${max}` : min !== undefined ? `of ${min} or more` : '';
  const hint = `Enter a ${whole ? 'whole number' : 'number (decimals allowed)'}${range ? ` ${range}` : ''}.`;
  const isValid = (candidate: string) => {
    const n = Number(candidate);
    return /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(candidate)
      && Number.isFinite(n)
      && (!whole || (/^-?\d+$/.test(candidate) && Number.isSafeInteger(n)))
      && (min === undefined || n >= min)
      && (max === undefined || n <= max);
  };
  const valid = isValid(text);
  const invalid = draft !== null && !valid;

  return (
    <>
      <input
        type="text"
        inputMode={whole ? 'numeric' : 'decimal'}
        value={text}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        aria-invalid={invalid}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          // A number that fits is used as it is typed, so the results never lag a box the reader is still in.
          if (isValid(next)) onAccept(Number(next));
        }}
        onBlur={() => {
          if (draft !== null && valid) {
            onAccept(number);
            setDraft(null);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') setDraft(null);
        }}
        className="min-h-11 min-w-0 w-full rounded-control border border-line-strong bg-panel px-3 text-body tabular-nums text-ink-title outline-none focus:border-blue-focus/50 focus:ring-1 focus:ring-blue-focus/30"
      />
      {/* What a box takes is read out with it; on screen it shows only while typing, so a full form is not a
          column of the same sentence. */}
      <span id={hintId} className={invalid ? 'text-xs text-negative' : 'sr-only'}>
        {hint}{invalid && shown && ` Results still use ${shown}.`}
      </span>
    </>
  );
}

export function SimulationLab({ portfolio, signals, soloMode = false, baseCurrency, start }: SimulationLabProps) {
  const [activePortfolio, setActivePortfolio] = useState(portfolio);
  // Empty means the reader has saved none: amounts are plain numbers and the page says so. Nobody signed in
  // (the example tour, built on US-listed names) shows its examples in US dollars.
  const opensIn = baseCurrency === undefined && !soloMode ? 'USD' : (baseCurrency?.toUpperCase() ?? '');
  const [activeCurrency, setActiveCurrency] = useState(opensIn);
  // A signed-in reader opens on a name they hold in their own currency. With none it is AMD, whose price is
  // filled in only for a US dollar reader: 512.84 read as A$ was a wrong figure (Lyra-comms, 21 Dec).
  const named = start?.symbol;
  const opensOn = named ?? (baseCurrency === undefined ? undefined : portfolio.find((h) => !h.retired && priceIn(opensIn, h.symbol, signals, portfolio) > 0)?.symbol) ?? EXAMPLE_TICKER;
  // Input state
  const [availableCash, setAvailableCash] = useState(5000);
  // Solo's book and currency are read in the browser, so it starts empty rather than on a name it may not keep.
  const [ticker, setTicker] = useState(soloMode ? (named ?? '') : opensOn);
  const [tradeAmount, setTradeAmount] = useState(2000);
  const [entryPrice, setEntryPrice] = useState(() => (soloMode ? 0 : priceIn(opensIn, opensOn, signals, portfolio)));
  const [stopPercent, setStopPercent] = useState(6);
  const [targetPercent, setTargetPercent] = useState(14);
  const [holdingPeriodDays, setHoldingPeriodDays] = useState(21);

  // Compounding / projection inputs
  const [monthlyTargetPercent, setMonthlyTargetPercent] = useState(2.5);
  const [numberOfTrades, setNumberOfTrades] = useState(12);
  const [winRateAssumption, setWinRateAssumption] = useState(55);

  // Scenario customization
  const [bullMovePercent, setBullMovePercent] = useState(20);
  const [bearMovePercent, setBearMovePercent] = useState(-15);
  // More boxes opens the eight after the drawing's first four. "Example" shows beside the page's name while the
  // starting values are untouched, as drawn.
  const [more, setMore] = useState(false);
  const [touched, setTouched] = useState(false);
  const accept = (set: (value: number) => void) => (value: number) => {
    setTouched(true);
    set(value);
  };
  // A price belongs to its ticker: a new one takes its own, never the last one's. With none, or one in another
  // currency than the amounts here, it is 0 and the page asks for the price.
  const changeTicker = (next: string) => {
    setTouched(true);
    setTicker(next);
    const symbol = next.trim();
    if (symbol === ticker.trim()) return;
    setEntryPrice(priceIn(activeCurrency, symbol, signals, activePortfolio));
  };

  const quotes = useSoloQuotes(signals, soloMode);

  // Read once, when More first opens: the win rate box is behind it. Undefined until the read answers.
  const [measuredRate, setMeasuredRate] = useState<MeasuredWinRate | null>();
  const [rateAsked, setRateAsked] = useState(false);
  useEffect(() => { if (more) setRateAsked(true); }, [more]);
  useEffect(() => {
    if (!rateAsked) return;
    let alive = true;
    void readMeasuredWinRate().then((rate) => { if (alive) setMeasuredRate(rate); });
    return () => { alive = false; };
  }, [rateAsked]);
  const rateNote = winRateNote(winRateAssumption, measuredRate);

  // Separate from the scenario seeding below, so a late quote never resets what is being typed.
  useEffect(() => {
    if (!soloMode) return;
    const refresh = () => setActivePortfolio(buildLocalPortfolioHoldings(loadLocalHoldings(), signals, quotes, { awaitSplits: soloMode }));
    refresh();
    window.addEventListener(PORTFOLIO_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PORTFOLIO_CHANGED_EVENT, refresh);
  }, [signals, soloMode, quotes]);

  useEffect(() => {
    if (!soloMode) return;
    const refreshCash = () => {
      const capital = loadOnboardingSummary()?.capital;
      const savedCash = capital?.cashAvailable;
      if (typeof savedCash === 'number' && savedCash >= 0) {
        setAvailableCash(savedCash);
      }
      if (capital?.baseCurrency) {
        setActiveCurrency(capital.baseCurrency.toUpperCase());
      }
    };
    refreshCash();
    const accountCurrency =
      loadOnboardingSummary()?.capital?.baseCurrency?.toUpperCase() ?? '';
    const held = loadLocalHoldings();
    const first = held.find((holding) => tradeCurrency(holding.symbol) === accountCurrency) ?? held[0];
    const firstSignal = first
      ? signals.find((signal) => signal.symbol === first.symbol)
      : undefined;
    if (named) {
      setTicker(named);
      // Solo's scan is a sample until it has read one: a sample price is never put in the box.
      setEntryPrice(priceIn(accountCurrency, named, signals.filter((signal) => !signal.sample), []));
    } else if (first) {
      setTicker(first.symbol);
      const quoteCurrency = tradeCurrency(first.symbol);
      setEntryPrice(
        // With no saved currency the price cannot be matched to one: left blank, not assumed to fit.
        accountCurrency !== '' && quoteCurrency === accountCurrency
          ? firstSignal?.close || first.averageBuyPrice
          : 0,
      );
    } else {
      // Do not seed an AUD account with an unexplained USD AMD example. Solo has no
      // authoritative FX feed here, so a blank scenario is more honest than mixed currencies.
      setTicker('');
      setEntryPrice(0);
    }
    window.addEventListener(
      ONBOARDING_SUMMARY_CHANGED_EVENT,
      refreshCash,
    );
    return () => {
      window.removeEventListener(
        ONBOARDING_SUMMARY_CHANGED_EVENT,
        refreshCash,
      );
    };
  }, [signals, soloMode, named]);
  const unit = activeCurrency ? ` (${activeCurrency})` : '';
  const cur = (value: number) =>
    Number.isFinite(value) ? money(value, activeCurrency) : '-';
  const scenarioReady =
    ticker.trim().length > 0 && entryPrice > 0 && tradeAmount > 0;

  // Why the price is empty, for a name Lyra knows is priced in another currency. A ticker it does not know
  // (or one still being typed) gets no claim about its currency. No-break spaces keep "US dollars" whole at 320.
  const symbol = ticker.trim();
  // The price Lyra put in the box is not something the reader typed: said while it is still there.
  const scan = signals.find((signal) => signal.symbol === symbol);
  const heldHere = activePortfolio.find((h) => h.symbol === symbol);
  const dayOf = (stamp: PriceStamp) => {
    const close = sharedCloseDay([stamp]);
    // "dated", as the words before it can already say "from" a source.
    return close ? `, ${close} close` : ` ${priceDaysWords([stamp])?.replace(/^from /, 'dated ')}`;
  };
  // Whose price was filled in and its day: the scan's, else the reader's own holding's, else what they paid. A sample is nobody's.
  const filled = !(entryPrice > 0) || signals.some((signal) => signal.sample) ? ''
    : entryPrice === scan?.close ? ` and Yahoo Finance's ${symbol} price${dayOf({ symbol, stamp: scan.lastUpdated, priceDay: scan.priceDay, priceFinal: scan.priceFinal })}`
    : entryPrice === heldHere?.currentPrice ? ` and the ${symbol} price from ${priceSources([heldHere])}${dayOf(priceStampOf(heldHere))}`
    : entryPrice === heldHere?.averagePrice ? ` and what you paid for ${symbol}`
    : '';
  const pricedIn = tradeCurrency(symbol, heldHere?.currency);
  const known = symbol === EXAMPLE_TICKER || heldHere !== undefined || signals.some((signal) => signal.symbol === symbol);
  const otherCurrency = !(entryPrice > 0) && known && pricedIn !== 'unknown' && pricedIn !== activeCurrency
    ? {
        line: `${symbol} is priced in ${(CURRENCY_NAMES[pricedIn] ?? pricedIn).replace(/ /g, '\u00a0')}.`,
        second: `Enter its price in ${activeCurrency ? currencySign(activeCurrency) : 'your currency'}.`,
      }
    : null;

  // With no currency saved, the figures are in the share's own money and none is changed.
  const paysToChange = activeCurrency === '' ? false : changesMoney(heldHere?.currency ?? pricedIn, activeCurrency);
  const crossCurrency = paysToChange ?? false;

  // Full analysis (recomputed on every input change)
  const analysis = useMemo(() => {
    const inputs: TradeInputs = {
      availableCash,
      ticker,
      tradeAmount,
      entryPrice,
      stopPercent,
      targetPercent,
      holdingPeriodDays,
      crossCurrency,
    };

    // Exposure is a share of cash in one currency, so only holdings in that currency count.
    return fullSimulationAnalysis(inputs, activePortfolio?.filter((h) => h.currency === activeCurrency) ?? null);
  }, [availableCash, ticker, tradeAmount, entryPrice, stopPercent, targetPercent, holdingPeriodDays, crossCurrency, activePortfolio, activeCurrency]);

  // Scenarios with custom bull/bear moves
  const scenarios = useMemo(() => {
    return calculateScenarioOutcomes(
      analysis.inputs,
      analysis.sizing,
      bullMovePercent,
      bearMovePercent
    );
  }, [analysis, bullMovePercent, bearMovePercent]);

  // Compounding projection
  const compoundingData = useMemo(() => {
    return calculateCompoundingProjection(availableCash, monthlyTargetPercent, numberOfTrades);
  }, [availableCash, monthlyTargetPercent, numberOfTrades]);

  // Win rate needed, for THIS trade: what its stop loses and its target makes after costs (34% for $2,000 at a 6%
  // stop and 14% target: 136.40 / (136.40 + 263.60)). With no stop or no target there is no figure, not an assumed 50%.
  const winRateAnalysis = useMemo(() => {
    const { riskDollar, rewardDollar } = analysis.riskReward;
    if (!(stopPercent > 0) || !(targetPercent > 0) || !(riskDollar > 0) || !(rewardDollar > 0)) return null;
    return calculateWinRate(rewardDollar, riskDollar);
  }, [analysis, stopPercent, targetPercent]);
  // Both are set, and the cost to buy and sell takes everything the target makes.
  const costsUseUpTarget = stopPercent > 0 && targetPercent > 0 && analysis.riskReward.rewardDollar <= 0;
  const hasStop = stopPercent > 0;
  const hasTarget = targetPercent > 0;
  // EV at the USER'S win-rate assumption (calculateWinRate's own EV is $0 by construction at breakeven).
  const assumptionEv = winRateAnalysis
    ? (winRateAnalysis.avgWinDollar * winRateAssumption) / 100 - winRateAnalysis.avgLossDollar * (1 - winRateAssumption / 100)
    : 0;

  const field = (id: string, label: string, input: ReactNode) => (
    <label className="grid min-w-0 gap-1" key={id}>
      <span id={id} className="text-sub font-medium text-ink-2">{label}</span>
      {input}
    </label>
  );
  // A box behind More (Entry price, Trade amount): open More and go to that box.
  const openField = (id: string) => {
    setMore(true);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(`input[aria-labelledby="${id}"]`);
      input?.scrollIntoView?.({ block: 'center' });
      input?.focus({ preventScroll: true });
    });
  };
  // Money in whole dollars, as drawn ("+$384", "$14,258"); a price per share keeps its cents.
  const whole = (value: number) => formatWholeMoney(value, activeCurrency);
  const signedWhole = (value: number) => `${Math.round(value) > 0 ? '+' : ''}${whole(value)}`;
  const months = compoundingData.length - 1;
  const finalBalance = compoundingData[months]?.endBalance ?? availableCash;
  const weight = formatPercent(analysis.riskReward.positionWeightPercent, 0);
  const shares = analysis.sizing.shares.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const shareWords = `${shares} ${shares === '1' ? 'share' : 'shares'}`;
  // As drawn: a trade the cash typed cannot pay for has no picture, only what is wrong.
  const tooLarge = scenarioReady && tradeAmount > availableCash;
  const { riskDollar, rewardDollar, riskRewardRatio } = analysis.riskReward;
  const { stopPrice, targetPrice } = analysis.sizing;
  // One decimal, as Plan a trade says the same figure. With none, the words under it say what is missing.
  const noRatio = riskRewardRatio !== null ? undefined
    : costsUseUpTarget ? 'Costs use up the target'
    : !hasStop && !hasTarget ? 'Add a stop and a target'
    : hasStop ? 'Add a target' : 'Add a stop';
  const lossWords = signedWhole(-riskDollar);
  const gainWords = signedWhole(rewardDollar);
  const lineLabel = [
    `${symbol} bought at ${cur(entryPrice)}.`,
    hasStop ? `Stop ${Number(stopPercent.toFixed(2))}% under at ${cur(stopPrice)}: ${lossWords}.` : 'No stop set.',
    hasTarget ? `Target ${Number(targetPercent.toFixed(2))}% over at ${cur(targetPrice)}: ${gainWords}.` : 'No target set.',
  ].join(' ');
  // A stop sells, so an outcome at or past it loses what the stop loses and ends at the stop's price.
  const outcomes = scenarios.map((scenario, place) => {
    const name = ['Bull', 'Base', 'Bear'][place]!;
    const end = outcomeEnd(name.toLowerCase(), scenario.priceMove, stopPercent, targetPercent);
    const stopped = end?.endsWith('your stop') ?? false;
    return { name, end, move: scenario.priceMove, money: stopped ? -riskDollar : scenario.pnlDollar, price: stopped ? stopPrice : scenario.resultPrice };
  });
  const needed = winRateAnalysis?.requiredWinRatePercent ?? null;

  return (
    <div data-follows-text className="space-y-3 pb-20 md:pb-0">
      <PageHeader title="What-if tests" sub="Pretend money. Sums from what you type." tag={touched ? undefined : 'Example'} />
      {start?.fromAsk && ticker === start.symbol ? <p className="px-1"><Tag kind="plain">From Ask</Tag></p> : null}
      {/* One column on a phone: the boxes, the pictures, then the rest. On a wide screen the pictures are on the right. */}
      <div className="grid items-start gap-3 xl:grid-cols-[360px_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
        <section aria-label="Your numbers" className="min-w-0">
          {!activeCurrency && (soloMode || baseCurrency === null) && (
            <div className="mb-3"><CurrencyNotSet leftOut="Amounts here are plain numbers, not in any currency." /></div>
          )}
          {/* The drawing's first four; the price line reads the cash, stop and target. */}
          <div data-stack className="grid grid-cols-2 items-start gap-2">
            {field('simulation-ticker', 'Ticker', (
              <input
                type="text"
                value={ticker}
                aria-labelledby="simulation-ticker"
                onChange={(e) => changeTicker(e.target.value.toUpperCase())}
                className="min-h-11 min-w-0 w-full rounded-control border border-line-strong bg-panel px-3 text-body tabular-nums text-ink-title outline-none focus:border-blue-focus/50 focus:ring-1 focus:ring-blue-focus/30"
              />
            ))}
            {field('simulation-available-cash', 'Cash', (
              <>
                <ScenarioNumber labelId="simulation-available-cash" value={availableCash} onAccept={accept(setAvailableCash)} min={0} />
                {tooLarge && <span className="text-small text-ink-3">Less than one trade needs</span>}
              </>
            ))}
            {field('simulation-stop-loss', 'Stop loss %', <ScenarioNumber labelId="simulation-stop-loss" value={stopPercent} onAccept={accept(setStopPercent)} min={0} />)}
            {field('simulation-target-profit', 'Target %', <ScenarioNumber labelId="simulation-target-profit" value={targetPercent} onAccept={accept(setTargetPercent)} min={0} />)}
          </div>
          <div id="simulation-more" data-stack className={more ? 'mt-2 grid grid-cols-2 items-start gap-2' : 'hidden'}>
            {/* Not drawn, and kept: the price and the amount are what the sizing reads. */}
            {field('simulation-entry-price', 'Entry price', <ScenarioNumber labelId="simulation-entry-price" value={entryPrice} onAccept={accept(setEntryPrice)} min={0} emptyAtZero />)}
            {field('simulation-trade-amount', 'Trade amount', <ScenarioNumber labelId="simulation-trade-amount" value={tradeAmount} onAccept={accept(setTradeAmount)} min={0} />)}
            {field('simulation-holding-period', 'Holding days', <ScenarioNumber labelId="simulation-holding-period" value={holdingPeriodDays} onAccept={accept(setHoldingPeriodDays)} whole min={1} />)}
            {field('simulation-assumed-win-rate', 'Win rate %', <ScenarioNumber labelId="simulation-assumed-win-rate" value={winRateAssumption} onAccept={accept(setWinRateAssumption)} min={0} max={100} />)}
            {field('simulation-bull-move', 'Bull move %', <ScenarioNumber labelId="simulation-bull-move" value={bullMovePercent} onAccept={accept(setBullMovePercent)} />)}
            {field('simulation-bear-move', 'Bear move %', <ScenarioNumber labelId="simulation-bear-move" value={bearMovePercent} onAccept={accept(setBearMovePercent)} />)}
            {field('simulation-monthly-target', 'Monthly target %', <ScenarioNumber labelId="simulation-monthly-target" value={monthlyTargetPercent} onAccept={accept(setMonthlyTargetPercent)} min={0} />)}
            {field('simulation-number-of-months', 'Months', <ScenarioNumber labelId="simulation-number-of-months" value={numberOfTrades} onAccept={accept(setNumberOfTrades)} whole min={1} max={MOST_MONTHS} />)}
          </div>
          {rateNote && (
            <p role="note" className={more ? 'mt-2 text-xs leading-snug text-accent' : 'hidden'}>
              {rateNote.map((line) => <span key={line} className="block">{line}</span>)}
            </p>
          )}
          {soloMode && (
            <p className={more ? 'mt-2 text-xs leading-snug text-blue-info' : 'hidden'}>
              Solo treats every amount as {activeCurrency || 'one currency'} and does not convert currencies.
            </p>
          )}
          <button
            type="button"
            onClick={() => setMore((open) => !open)}
            aria-expanded={more}
            aria-controls="simulation-more"
            className="terminal-panel mt-3 flex min-h-[52px] w-full items-center justify-between gap-3 rounded-panel px-4 text-left text-body font-semibold text-ink"
          >
            {more ? 'Fewer boxes' : 'More boxes'}
            <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className={`shrink-0 text-ink-3 transition-transform ${more ? 'rotate-180' : ''}`} />
          </button>
        </section>

        <div className="min-w-0 space-y-3 xl:col-start-2 xl:row-span-2 xl:row-start-1">
          {!scenarioReady ? (
            <div className="terminal-panel rounded-panel">
              <EmptyState
                line={otherCurrency?.line ?? (symbol.length > 0 && entryPrice > 0
                  ? 'Enter a trade amount above 0'
                  : `Enter a ticker and a positive ${activeCurrency ? `${activeCurrency} ` : ''}entry price`)}
                second={otherCurrency?.second ?? 'Then the results show.'}
                action={!(entryPrice > 0)
                  ? <TextAction label="Change Entry price" onClick={() => openField('simulation-entry-price')} />
                  : !(tradeAmount > 0)
                    ? <TextAction label="Change Trade amount" onClick={() => openField('simulation-trade-amount')} />
                    : undefined}
              />
            </div>
          ) : tooLarge ? (
            <Notice kind="caution" headline="Larger than your cash" lines={['This trade needs money you have not entered.', 'No picture is drawn until it fits.']} />
          ) : (
            <>
              <section aria-label="Reward to risk" className="terminal-panel rounded-panel px-4 pb-[12px] pt-[12px]">
                <HeadlineFigure label="Reward to risk" value={riskRewardRatio === null ? 'None' : `${Number(riskRewardRatio.toFixed(1))} to 1`} sub={noRatio} note={`${shareWords} of ${symbol} · ${weight} of your cash`} />
                <div className="mt-[12px]">
                  <PlanLine
                    buy={{ price: entryPrice, text: cur(entryPrice) }}
                    stop={hasStop ? { price: stopPrice, text: signedMove(-stopPercent) } : null}
                    target={hasTarget ? { price: targetPrice, text: signedMove(targetPercent) } : null}
                    loss={lossWords}
                    gain={gainWords}
                    gainIsLoss={rewardDollar < 0}
                    label={lineLabel}
                  />
                </div>
              </section>

              <section aria-label="Three outcomes" className="terminal-panel rounded-panel px-4 pb-[12px]">
                <h2 className="pb-[4px] pt-[12px] text-body font-[650] text-ink">Three outcomes</h2>
                {outcomes.map(({ name, end }) => (end ? <p key={name} className="text-small text-ink-3">{end}</p> : null))}
                <div className="mt-[8px]">
                  <MoveBars
                    words
                    whole
                    label="What each outcome makes or loses"
                    rows={outcomes.map(({ name, move, money: made }) => ({ name: `${name} ${signedMove(move)}`, value: made, text: signedWhole(made), plain: Math.round(made) === 0 }))}
                  />
                </div>
              </section>

              <p className="text-small text-ink-3">{`Every result counts about ${cur(analysis.sizing.tradeCost)} to buy and sell.`}</p>
              {paysToChange === null && (
                <p className="text-small text-ink-2">{`No currency cost is counted: Lyra can't tell which currency ${symbol} is priced in.`}</p>
              )}
            </>
          )}
        </div>

        {!tooLarge && (
          <section aria-label="Win rate, size and compounding" className="terminal-panel min-w-0 rounded-panel px-4">
            {scenarioReady && (
              <div className="border-b border-line py-[12px]">
                {needed !== null ? (
                  <RangeBar
                    head={{ name: 'Win rate needed to break even', figure: formatPercent(needed, 0) }}
                    fills={[{ name: 'Needed', share: needed / 100, tone: 'own' }]}
                    mark={{ at: winRateAssumption / 100, name: `Your assumed win rate: ${Number(winRateAssumption.toFixed(2))}%` }}
                    label={`This trade breaks even when ${formatPercent(needed, 0)} of trades like it win, and you assumed ${Number(winRateAssumption.toFixed(2))}%.`}
                  />
                ) : (
                  <>
                    <p className="text-sub text-ink-2">Win rate needed to break even</p>
                    <p className="mt-[2px] text-small text-ink-3">
                      {costsUseUpTarget
                        ? 'The cost to buy and sell uses up all this target makes, so even a win makes no money.'
                        : 'Enter a stop loss and a target above 0% to see it.'}
                    </p>
                  </>
                )}
              </div>
            )}
            <ul>
              {scenarioReady && (
                <OpeningRow name="Position size" second={`${shareWords} · ${weight} of cash`} secondWraps chevron="right">
                  <div className="space-y-3">
                    <FigureGrid
                      look="grid-cols-2 min-[400px]:grid-cols-3 xl:grid-cols-2"
                      figures={[
                        ['Shares', formatNumber(analysis.sizing.shares, 2), 'text-ink-title'],
                        ['Stop price', hasStop ? cur(stopPrice) : 'n/a', hasStop ? 'text-negative' : 'text-ink-3'],
                        ['Target price', hasTarget ? cur(targetPrice) : 'n/a', hasTarget ? 'text-positive' : 'text-ink-3'],
                        ['Bull case price', cur(outcomes[0]!.price), 'text-ink'],
                        ['Bear case price', cur(outcomes[2]!.price), 'text-ink'],
                      ]}
                    />
                    <FigureGrid
                      look="grid-cols-2"
                      figures={[
                        [`Risk${unit}`, hasStop ? cur(riskDollar) : 'n/a', hasStop ? toneClass(-1) : 'text-ink-3'],
                        [`Reward${unit}`, hasTarget ? cur(rewardDollar) : 'n/a', hasTarget ? toneClass(rewardDollar) : 'text-ink-3'],
                        ['Risk % of cash', hasStop ? formatPercent(analysis.riskReward.riskPercent) : 'n/a', hasStop ? toneClass(-1) : 'text-ink-3'],
                        ['Reward % of cash', hasTarget ? formatPercent((rewardDollar / availableCash) * 100) : 'n/a', hasTarget ? toneClass(rewardDollar) : 'text-ink-3'],
                        ['R:R ratio', riskRewardRatio === null ? 'n/a' : formatNumber(riskRewardRatio, 2), 'text-ink-title'],
                        [`Result per trade${unit}`, winRateAnalysis ? cur(assumptionEv) : 'n/a', winRateAnalysis ? toneClass(assumptionEv) : 'text-ink-3'],
                      ]}
                    />
                    {winRateAnalysis && <p className="text-small text-ink-3">{`The result per trade is at your ${formatPercent(winRateAssumption, 0)} win rate.`}</p>}
                    <FigureGrid
                      look="grid-cols-2"
                      figures={[
                        ['Position weight (share of your cash)', formatPercent(analysis.riskReward.positionWeightPercent, 1), 'text-ink-title'],
                        ['Total portfolio exposure', formatPercent(analysis.exposure.totalExposureAfterTrade, 1), 'text-blue-focus'],
                        ['Available capital', cur(availableCash), 'text-ink'],
                        ['Holdings in your book', activePortfolio.length.toString(), 'text-ink'],
                      ]}
                    />
                  </div>
                </OpeningRow>
              )}
              <OpeningRow name={`Compounding, ${months} ${months === 1 ? 'month' : 'months'}`} value={whole(finalBalance)}>
                <Compounding
                  balances={compoundingData.map((month) => month.endBalance)}
                  monthlyPercent={monthlyTargetPercent}
                  currency={activeCurrency}
                  onMonths={accept(setNumberOfTrades)}
                />
              </OpeningRow>
            </ul>
          </section>
        )}
      </div>
      <SourceLine source={`Worked out from what you typed${filled} · Not a forecast`} />
    </div>
  );
}

/** Small named figures, two or three across, each one whole. */
function FigureGrid({ figures, look }: { figures: Array<[label: string, value: string, tone: string]>; look: string }) {
  return (
    <div data-part-tiles className={`grid gap-1.5 ${look}`}>
      {figures.map(([label, value, tone]) => (
        <div key={label}>
          <p className="text-xs font-medium text-ink-2">{label}</p>
          <p className={`numeric mt-1 break-words font-mono text-body font-semibold [overflow-wrap:anywhere] ${tone}`}>{value}</p>
        </div>
      ))}
    </div>
  );
}

const SPANS = [{ value: '6', label: '6M' }, { value: '12', label: '12M' }, { value: '24', label: '24M' }];

/**
 * The cash month by month at the monthly target, as practice-simulation-b-v3.html draws it: the end balance, what it
 * added, then the line with its scale and months. The span buttons write the Months box, so any other number typed
 * there still works and no button is chosen.
 */
function Compounding({ balances, monthlyPercent, currency, onMonths }: {
  balances: number[];
  monthlyPercent: number;
  currency: string;
  onMonths: (months: number) => void;
}) {
  const months = balances.length - 1;
  const start = balances[0] ?? 0;
  const end = balances[months] ?? start;
  const added = end - start;
  const words = (value: number) => formatWholeMoney(value, currency);
  const span = `After ${months} ${months === 1 ? 'month' : 'months'} at ${Number(monthlyPercent.toFixed(2))}% a month`;
  const marks = priceMarks(Math.min(...balances), Math.max(...balances));
  // Thousands as "12k" once the scale reaches them, as drawn, so a figure fits the room beside the chart.
  const sign = currency ? currencySign(currency) : '';
  const scale = (mark: number) => (marks[0]! >= 1000 ? `${sign}${Number((mark / 1000).toFixed(2))}k` : `${sign}${Number(mark.toFixed(2))}`);
  const today = localDayIso(new Date());
  // The middle month is named only where it is a whole number of months in.
  const days = (months % 2 === 0 ? [0, months / 2, months] : [0, months]).map((ahead) => monthWords(addMonths(today, ahead) ?? today));
  return (
    <div className="space-y-[8px]">
      <HeadlineFigure
        label={span}
        value={words(end)}
        change={`${Math.round(added) > 0 ? '+' : ''}${words(added)}`}
        tone={Math.round(added) > 0 ? 'up' : 'flat'}
        note={<><span className="block">{`From your ${words(start)}.`}</span><span className="block">Not a forecast.</span></>}
      />
      <SpanSwitch label="Months drawn" value={String(months)} onChange={(value) => onMonths(Number(value))} options={SPANS} />
      <PriceChart
        points={balances}
        marks={marks}
        markWords={scale}
        days={days}
        label={`${span}: from ${words(start)} to ${words(end)}.`}
      />
    </div>
  );
}
