'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import { Clock, Coins, Repeat, Scale, Target, TrendingUp, type LucideIcon } from 'lucide-react';
import {
  calculateCompoundInterest,
  calculateDividends,
  calculatePositionSizing,
  calculateCAGR,
  calculateRule72,
  doublingSentence,
  calculateDCA,
  calculateProfitTarget,
} from '@/lib/calculators';
import { HandsOver } from '@/components/HandsOver';
import { AmountField, amountProblem, type AmountRange } from '@/components/forms/AmountField';
import { lossAtStop } from '@/lib/edge/costs';
import { formatCurrency, formatPercent, formatSignedPercent, formatWholeCurrency } from '@/lib/format';
import { BackRow, Chips, OpeningRow, PageHeader, SwitchRow } from '@/components/ScreenKitForms';
import { Action, HeadlineFigure, Notice, PlainRow, SourceLine, kitLabelClass } from '@/components/ScreenKit';
import { AgainstIndexChart, ChartKeys, PinShape } from '@/components/ScreenKitCharts';
import { PlanLine, RangeBar } from '@/components/ScreenKitPlan';
import { PriceChart } from '@/components/ScreenKitPrice';
import { priceMarks } from '@/components/tickers/candles';

type Tab = 'compound' | 'dividends' | 'position' | 'cagr' | 'dca' | 'profit';

/**
 * The six, in the drawing's order: name, what it works out, tile. Every tile is in the Practice group's amber.
 * A no-break space keeps "Rule of 72" whole at 320.
 */
const CALCULATORS: Record<Tab, { name: string; says: string; icon: LucideIcon }> = {
  compound: { name: 'Compound interest', says: 'How a balance grows', icon: TrendingUp },
  dividends: { name: 'Dividends', says: 'Income, with or without reinvesting', icon: Coins },
  position: { name: 'Position size', says: 'Shares for the risk you set', icon: Scale },
  cagr: { name: 'Growth rate and Rule\u00a0of\u00a072', says: 'Yearly rate and doubling time', icon: Clock },
  dca: { name: 'Dollar-cost averaging', says: 'The same amount each period', icon: Repeat },
  profit: { name: 'Profit target', says: 'Risk against reward', icon: Target },
};

/** The calculator a history entry names, if it names one. */
function calculatorIn(state: unknown): Tab | null {
  const asked = (state as { calculator?: unknown } | null)?.calculator;
  return typeof asked === 'string' && asked in CALCULATORS ? (asked as Tab) : null;
}

/** Whole dollars where there are no cents, as drawn ("$1,275"); the cents when there are some. */
const money = (value: number) => (Number.isInteger(value) ? formatWholeCurrency(value) : formatCurrency(value));
/** Shares and units, with a fraction only when there is one. */
const count = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 4 });
const years = (value: number) => `${count(value)} ${value === 1 ? 'year' : 'years'}`;

/** An amount short enough for a chart's edge: "$0", "$50k", "$1.2m", "$24.5", "$0.025". A mark is round, so it keeps every place it has. */
const edgeMoney = (value: number) => {
  const size = Math.abs(value);
  const [divide, unit]: [number, string] = size >= 1_000_000 ? [1_000_000, 'm'] : size >= 1000 ? [1000, 'k'] : [1, ''];
  return `${value < 0 ? '-' : ''}$${Number((size / divide).toPrecision(7))}${unit}`;
};
/** The words along a chart's foot: its two ends, and the middle when that is a whole one. */
const foot = (first: number, last: number, word: (place: number) => string) => {
  const middle = (first + last) / 2;
  return last > first && Number.isInteger(middle) ? [word(first), word(middle), word(last)] : [word(first), word(last)];
};
const yearWord = (year: number) => (year === 0 ? 'Now' : `Year ${count(year)}`);

/** One line of money over time, as drawn: round amounts down the right and the time along the foot. */
function MoneyLine({ values, days, label, levels, buys }: { values: number[]; days: string[]; label: string; levels?: number[]; buys?: number[] }) {
  const every = [...values, ...(levels ?? [])];
  return <PriceChart points={values} marks={priceMarks(Math.min(...every), Math.max(...every))} markWords={edgeMoney} levels={levels} buys={buys} days={days} label={label} />;
}

const KEYS = 'flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2';
const KEY = 'inline-flex min-h-[24px] items-center gap-[6px]';

const WIDE = '(min-width: 1024px)';
const watchWide = (changed: () => void) => {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener?.('change', changed);
  return () => query?.removeEventListener?.('change', changed);
};
/** A laptop-width screen, where the list and the open calculator sit side by side. The server, and a browser without matchMedia, read as a phone. */
function useWide(): boolean {
  return useSyncExternalStore(watchWide, () => Boolean(window.matchMedia?.(WIDE)?.matches), () => false);
}

/**
 * One calculator, as practice-calculators-b-v3.html draws it: its boxes, then one card that leads with the answer
 * as the largest thing, a picture of it under that, and the rest in rows.
 */
function CalculatorStep({ name, focus, boxes, choice, answer }: {
  name: string;
  focus: Ref<HTMLElement>;
  boxes: ReactNode;
  /** A choice that is not a figure, under the boxes. */
  choice?: ReactNode;
  /** Null while a box is wrong: nothing is worked out from it. */
  answer: { figure: ReactNode; line?: string; limit?: string; picture?: ReactNode; rows?: ReactNode; next?: ReactNode } | null;
}) {
  return (
    <section ref={focus} tabIndex={-1} aria-label={name} className="grid scroll-mt-24 gap-3">
      <div className="space-y-3">
        <div data-stack className="grid grid-cols-2 items-end gap-x-2 gap-y-3">{boxes}</div>
        {choice}
      </div>
      {answer ? (
        <div className="min-w-0 space-y-3">
          <div className="terminal-panel rounded-panel">
            <section aria-label="Answer" className="px-4 pb-[8px] pt-[16px]">
              {answer.figure}
              {answer.line ? <p className="mt-[2px] text-small text-ink-3">{answer.line}</p> : null}
              {/* A limit the answer runs past, in the ink of the figure it is about. */}
              {answer.limit ? <p className="mt-[2px] text-sub text-ink">{answer.limit}</p> : null}
            </section>
            {answer.picture ? <div className="grid gap-[8px] px-4 pb-[12px] pt-[4px]">{answer.picture}</div> : null}
            {answer.rows ? <ul className="border-t border-line px-4">{answer.rows}</ul> : null}
          </div>
          {answer.next}
          <SourceLine source="An estimate from what you typed" />
        </div>
      ) : (
        // A wrong figure holds the answer back: the box is marked and the line under the boxes says what to type.
        <Notice kind="caution" headline="Fix the marked box to see the answer." />
      )}
    </section>
  );
}

/** A worked explanation behind one tap, in the rows it explains. */
const explained = (name: string, lines: string[]) => (
  <OpeningRow name={name}>
    <div className="space-y-1">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  </OpeningRow>
);

export function CalculatorsView() {
  const calculator = useRef<HTMLElement>(null);
  // The list of six comes first; a calculator opens on its own step at the same address. The step is
  // a history entry, so Back (the button or the phone's own gesture) returns to the list.
  const [activeTab, setActiveTab] = useState<Tab | null>(null);
  useEffect(() => {
    // A reload opens on the list, but the entry it reloaded may still name a calculator: clear it
    // (keeping Next's own state), or Back from the next calculator would land on the old one.
    const state = window.history.state as Record<string, unknown> | null;
    if (calculatorIn(state)) {
      const { calculator: _stale, ...rest } = state ?? {};
      window.history.replaceState(rest, '', window.location.href);
    }
    const onPop = (event: PopStateEvent) => setActiveTab(calculatorIn(event.state));
    // A page restored from the back/forward cache shows the step its entry names.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setActiveTab(calculatorIn(window.history.state));
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);
  const openTab = (tab: Tab) => {
    setActiveTab(tab);
    const state = window.history.state as Record<string, unknown> | null;
    window.history.pushState({ ...(state ?? {}), calculator: tab }, '', window.location.href);
    requestAnimationFrame(() => {
      calculator.current?.focus({ preventScroll: true });
      window.scrollTo?.({ top: 0 });
    });
  };
  const backToList = () => {
    if (calculatorIn(window.history.state)) window.history.back();
    else setActiveTab(null);
  };

  // Compound Interest state
  const [ciPrincipal, setCiPrincipal] = useState(10000);
  const [ciMonthly, setCiMonthly] = useState(500);
  const [ciRate, setCiRate] = useState(7);
  const [ciYears, setCiYears] = useState(10);
  const [compounding, setCompounding] = useState<'1' | '4' | '12'>('12');

  // Dividend state
  const [divInvestment, setDivInvestment] = useState(10000);
  const [divPrice, setDivPrice] = useState(50);
  const [divYield, setDivYield] = useState(3.5);
  const [divYears, setDivYears] = useState(10);
  const [divDrip, setDivDrip] = useState(false);
  const [divGrowth, setDivGrowth] = useState(0);

  // Position Sizing state
  const [posAccount, setPosAccount] = useState(50000);
  const [posRisk, setPosRisk] = useState(1);
  const [posEntry, setPosEntry] = useState(100);
  const [posStop, setPosStop] = useState(95);
  // The boxes start on an example. Only what the reader has typed over is theirs to take to a trade plan.
  const [posTyped, setPosTyped] = useState({ account: false, risk: false, entry: false, stop: false });
  const typing = (what: keyof typeof posTyped, set: (value: number) => void) => (value: number) => {
    setPosTyped((typed) => ({ ...typed, [what]: true }));
    set(value);
  };

  // CAGR state
  const [cagrStart, setCAGRStart] = useState(10000);
  const [cagrEnd, setCAGREnd] = useState(20000);
  const [cagrYears, setCAGRYears] = useState(5);

  // DCA state
  const [dcaAmount, setDcaAmount] = useState(1000);
  const [dcaPeriods, setDcaPeriods] = useState(12);
  const [dcaCurrentPrice, setDcaCurrentPrice] = useState(50);
  const [dcaAveragePrice, setDcaAveragePrice] = useState(48);

  // Profit Target state
  const [profitEntry, setProfitEntry] = useState(100);
  const [profitTarget, setProfitTarget] = useState(10);
  const [profitStop, setProfitStop] = useState(5);
  const [profitShares, setProfitShares] = useState(100);

  const [posPartShares, setPosPartShares] = useState(false);

  // Every figure box: its label, its range, and what is wrong with what is in it right now.
  const field = (id: string, label: string, value: number, onChange: (value: number) => void, range: AmountRange) => ({
    id,
    label,
    value,
    onChange,
    integer: range.integer,
    error: amountProblem(value, range),
  });
  const MONEY = { max: 100_000_000, unit: '$' } as const;
  const PRICE = { min: 0.01, max: 1_000_000, unit: '$', price: true } as const;
  const F = {
    ciPrincipal: field('ci-principal', 'Start with', ciPrincipal, setCiPrincipal, { min: 100, ...MONEY }),
    ciMonthly: field('ci-monthly', 'Add each month', ciMonthly, setCiMonthly, { min: 0, ...MONEY }),
    ciRate: field('ci-rate', 'Yearly rate %', ciRate, setCiRate, { min: 0, max: 20, unit: '%' }),
    ciYears: field('ci-years', 'Years', ciYears, setCiYears, { min: 1, max: 50, integer: true }),
    divInvestment: field('div-investment', 'Start with', divInvestment, setDivInvestment, { min: 100, ...MONEY }),
    divPrice: field('div-price', 'Share price', divPrice, setDivPrice, PRICE),
    divYield: field('div-yield', 'Dividend yield %', divYield, setDivYield, { min: 0, max: 15, unit: '%' }),
    divGrowth: field('div-growth', 'Dividend growth\u00a0%', divGrowth, setDivGrowth, { min: 0, max: 10, unit: '%' }),
    divYears: field('div-years', 'Years', divYears, setDivYears, { min: 1, max: 30, integer: true }),
    posAccount: field('pos-account', 'Account', posAccount, typing('account', setPosAccount), { min: 1000, ...MONEY }),
    posRisk: field('pos-risk', 'Risk % a trade', posRisk, typing('risk', setPosRisk), { min: 0.1, max: 5, unit: '%' }),
    posEntry: field('pos-entry', 'Entry price', posEntry, typing('entry', setPosEntry), PRICE),
    posStop: field('pos-stop', 'Stop price', posStop, typing('stop', setPosStop), PRICE),
    cagrStart: field('cagr-start', 'Start value', cagrStart, setCAGRStart, { min: 100, ...MONEY }),
    cagrEnd: field('cagr-end', 'End value', cagrEnd, setCAGREnd, { min: 100, ...MONEY }),
    cagrYears: field('cagr-years', 'Years', cagrYears, setCAGRYears, { min: 1, max: 50 }),
    dcaAmount: field('dca-amount', 'Amount each month', dcaAmount, setDcaAmount, { min: 100, ...MONEY }),
    dcaPeriods: field('dca-periods', 'Months', dcaPeriods, setDcaPeriods, { min: 1, max: 120, integer: true }),
    dcaCurrentPrice: field('dca-current-price', 'Price now', dcaCurrentPrice, setDcaCurrentPrice, PRICE),
    dcaAveragePrice: field('dca-average-price', 'Price at the start', dcaAveragePrice, setDcaAveragePrice, PRICE),
    profitEntry: field('profit-entry', 'Entry price', profitEntry, setProfitEntry, PRICE),
    profitShares: field('profit-shares', 'Shares', profitShares, setProfitShares, { min: 1, max: 10000 }),
    profitTarget: field('profit-target', 'Target %', profitTarget, setProfitTarget, { min: 0.1, max: 50, unit: '%' }),
    profitStop: field('profit-stop', 'Stop loss %', profitStop, setProfitStop, { min: 0.1, max: 20, unit: '%' }),
  };
  // A position is sized for a buy, so the stop sits under the entry.
  if (!F.posEntry.error && !F.posStop.error) {
    if (posStop > posEntry) F.posStop.error = 'A stop for a buy sits below the entry. Enter a price under the entry.';
    else if (posStop === posEntry) F.posStop.error = 'Entry and stop are the same, so there is no risk to size. Enter a stop below the entry.';
  }
  type Box = keyof typeof F;
  const ok = (...names: Box[]) => names.every((name) => !F[name].error);
  // The lines about wrong boxes sit together under the form, so with more than one each names its box.
  const boxes = (...names: Box[]) => {
    const several = names.filter((name) => F[name].error).length > 1;
    return names.map((name) => {
      const { error, ...box } = F[name];
      return <AmountField key={box.id} {...box} error={error && several ? `${box.label}: ${error}` : error} />;
    });
  };

  // Results are derived from the inputs on every render. Holding them in state meant each change
  // handler read the value from before the change, so every answer was one input behind and the
  // panels stayed empty until something moved. Nothing is worked out while a box on that
  // calculator is wrong: the panel says so instead (CalculatorStep).
  const ciResult = ok('ciPrincipal', 'ciMonthly', 'ciRate', 'ciYears') ? calculateCompoundInterest(ciPrincipal, ciMonthly, ciRate, ciYears, Number(compounding)) : null;
  const divResult = ok('divInvestment', 'divPrice', 'divYield', 'divGrowth', 'divYears') ? calculateDividends(divInvestment, divPrice, divYield, divYears, divDrip, divGrowth) : null;
  const posResult = ok('posAccount', 'posRisk', 'posEntry', 'posStop') ? calculatePositionSizing(posAccount, posRisk, posEntry, posStop) : null;
  // Whole shares unless the reader asks for the fraction: nobody buys 100.0000 shares.
  const posExactShares = posResult ? posResult.positionSizeShares : 0;
  const posShares = !posResult ? 0 : posPartShares ? posExactShares : posResult.wholeShares;
  const posAtStop = posResult && posShares > 0 ? lossAtStop(posShares, { entryPrice: posEntry, stopPrice: posStop }) : null;
  const cents = (value: number) => Math.round(value * 100) / 100;
  // The risk sets the size, not the account: a stop close to the entry can size more shares than the account buys.
  const posOver = posResult !== null && cents(posShares * posEntry) > posAccount;
  const cagrResult = ok('cagrStart', 'cagrEnd', 'cagrYears') ? calculateCAGR(cagrStart, cagrEnd, cagrYears) : null;
  const r72Result = cagrResult ? calculateRule72(cagrResult.annualGrowthRate * 100) : null;

  // Deterministic price path: straight interpolation from average to current price, so the same
  // inputs always give the same answer.
  const dcaOk = ok('dcaAmount', 'dcaPeriods', 'dcaCurrentPrice', 'dcaAveragePrice');
  const dcaPrices = Array.from({ length: dcaOk ? dcaPeriods : 0 }, (_, i) => {
    const t = dcaPeriods > 1 ? i / (dcaPeriods - 1) : 0;
    return dcaAveragePrice + t * (dcaCurrentPrice - dcaAveragePrice);
  });
  const dcaResult = dcaOk ? calculateDCA(dcaAmount, dcaPeriods, dcaPrices, dcaCurrentPrice) : null;
  const profitResult = ok('profitEntry', 'profitTarget', 'profitStop', 'profitShares') ? calculateProfitTarget(profitEntry, profitTarget, profitStop, profitShares) : null;
  const noProfitRatio = profitStop > 0 ? 'Costs use up the target' : 'No stop set';

  const loseAtStop = profitResult && profitStop > 0 ? lossAtStop(profitShares, { entryPrice: profitEntry, stopPrice: profitEntry * (1 - profitStop / 100) }).loss : null;

  // On a laptop the list stays on the left and a calculator is always open beside it: the first, until one is picked.
  const wide = useWide();
  const shown: Tab | null = activeTab ?? (wide ? 'compound' : null);
  const onList = wide || !shown;

  // Compound interest: the balance against what was put in, at each compounding period.
  const ciBalances = ciResult ? [ciPrincipal, ...ciResult.periodBalances.map((point) => point.balance)] : [];
  const ciPutIn = ciResult ? [ciPrincipal, ...ciResult.periodBalances.map((point) => point.balance - point.interest)] : [];
  // The kit's scale has round steps up to 1,000, so a larger amount is drawn in a unit that brings it under that.
  const ciSpan = Math.max(0, ...ciBalances);
  const ciUnit = ciSpan >= 1000 ? 10 ** (Math.floor(Math.log10(ciSpan)) - 2) : 1;
  const divIncomes = divResult ? divResult.projectedIncome.map((point) => point.income) : [];
  const divLast = divIncomes[divIncomes.length - 1] ?? 0;
  const divMore = divResult ? cents(divLast - divResult.year1Income) : 0;
  // The growth line: the start value growing at the yearly rate, drawn in 24 steps.
  const cagrLine = cagrResult ? Array.from({ length: 25 }, (_, step) => cagrStart * (1 + cagrResult.annualGrowthRate) ** ((cagrYears * step) / 24)) : [];
  const posIn = cents(posShares * posEntry);

  return (
    <div data-follows-text className="space-y-3 pb-20 md:pb-0">
      {shown && !wide && <BackRow label="Calculators" onBack={backToList} />}
      <PageHeader title={shown && !wide ? CALCULATORS[shown].name : 'Calculators'} sub={onList ? 'Six sums with pretend figures' : undefined} />

      <div className={wide ? 'grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-3' : 'space-y-3'}>
      {onList && (
        <div className="space-y-3">
          <ul className="terminal-panel rounded-panel px-4" aria-label="The six calculators">
            {(Object.keys(CALCULATORS) as Tab[]).map((tab) => {
              const { name, says, icon } = CALCULATORS[tab];
              return <PlainRow key={tab} name={name} second={says} icon={icon} group="practice" chevron onClick={() => openTab(tab)} />;
            })}
          </ul>
          {!shown && <SourceLine source="Estimates from what you type" />}
        </div>
      )}

      {shown && (
      <div className="min-w-0 space-y-3">
      {wide && <h2 className={kitLabelClass}>{CALCULATORS[shown].name}</h2>}

      {shown === 'compound' && (
        <CalculatorStep
          name={CALCULATORS.compound.name}
          focus={calculator}
          boxes={boxes('ciPrincipal', 'ciMonthly', 'ciRate', 'ciYears')}
          choice={
            <Chips
              label="Compounding"
              value={compounding}
              onChange={setCompounding}
              options={[
                { value: '1', label: 'Yearly' },
                { value: '4', label: 'Quarterly' },
                { value: '12', label: 'Monthly' },
              ]}
            />
          }
          answer={
            ciResult && {
              figure: (
                <HeadlineFigure
                  label="Final balance"
                  value={formatWholeCurrency(ciResult.finalBalance)}
                  change={`${ciResult.totalInterest > 0 ? '+' : ''}${formatWholeCurrency(ciResult.totalInterest)} interest`}
                  tone={ciResult.totalInterest > 0 ? 'up' : 'flat'}
                  note={`You put in ${formatWholeCurrency(ciResult.totalContributed)}`}
                />
              ),
              // The space between the two lines is the interest.
              picture: (
                <>
                  <AgainstIndexChart
                    own={ciBalances.map((value) => value / ciUnit)}
                    index={ciPutIn.map((value) => value / ciUnit)}
                    days={foot(0, ciYears, yearWord)}
                    format={(mark) => edgeMoney(mark * ciUnit)}
                    label={`The balance over ${years(ciYears)}: ${formatWholeCurrency(ciResult.finalBalance)} from ${formatWholeCurrency(ciResult.totalContributed)} put in`}
                  />
                  <ChartKeys label="Lines in the chart" keys={[{ name: 'Balance', slot: 'own' }, { name: 'What you put in', slot: 'index' }]} />
                </>
              ),
            }
          }
        />
      )}

      {shown === 'dividends' && (
        <CalculatorStep
          name={CALCULATORS.dividends.name}
          focus={calculator}
          boxes={boxes('divInvestment', 'divPrice', 'divYield', 'divGrowth', 'divYears')}
          answer={
            divResult && {
              figure: (
                <HeadlineFigure
                  label={`Income in year ${divYears}`}
                  value={money(divLast)}
                  change={divMore === 0 ? undefined : `${divMore > 0 ? '+' : '-'}${money(Math.abs(divMore))} on year 1`}
                  tone={divMore > 0 ? 'up' : divMore < 0 ? 'down' : 'flat'}
                  note={`${formatWholeCurrency(divResult.totalProjectedIncome)} over ${divYears === 1 ? 'the year' : `the ${divYears} years`}`}
                />
              ),
              picture: divIncomes.length > 1 ? <MoneyLine values={divIncomes} days={foot(1, divYears, yearWord)} label={`Income each year: ${money(divResult.year1Income)} in year 1, ${money(divLast)} in year ${divYears}`} /> : undefined,
              rows: (
                <>
                  <SwitchRow name="Reinvest dividends" checked={divDrip} onChange={setDivDrip} />
                  <PlainRow tall name="Final value" value={formatWholeCurrency(divResult.finalPortfolioValue)} />
                  <OpeningRow name="More results" second="Yield on cost, share count">
                    <ul>
                      <PlainRow tall name="Yield on cost" value={formatPercent(divResult.yieldOnCost)} />
                      <PlainRow tall name="Shares at the end" value={count(divResult.finalShareCount)} />
                      <PlainRow tall name="Income in year 1" value={money(divResult.year1Income)} />
                    </ul>
                  </OpeningRow>
                </>
              ),
            }
          }
        />
      )}

      {shown === 'position' && (
        <CalculatorStep
          name={CALCULATORS.position.name}
          focus={calculator}
          boxes={boxes('posAccount', 'posRisk', 'posEntry', 'posStop')}
          answer={
            posResult && {
              figure: <HeadlineFigure label="Position size" value={count(posShares)} unit={posShares === 1 ? 'share' : 'shares'} />,
              // The exact figure is never hidden: when whole shares are shown and the sum is not whole, a line says it.
              line:
                posAtStop === null
                  ? posExactShares === 0
                    ? 'No share fits: the cost to buy and sell alone is over this risk.'
                    : `Less than one whole share fits this risk: the exact figure is ${count(posExactShares)}.`
                  : // What these shares lose at the stop with the cost to buy and sell, never over the limit.
                    `${money(posIn)}, risking ${money(posAtStop.loss)} with costs.`,
              limit: posOver ? `More than the ${money(posAccount)} account can hold.` : undefined,
              // The account as one bar, to scale: the position, and the end of it that is lost at the stop.
              picture: posAtStop ? (
                <RangeBar
                  head={{ name: 'Your account', figure: money(posAccount) }}
                  fills={[
                    { name: 'In the position:', figure: money(posIn), share: Math.max(0, posIn - posAtStop.loss) / posAccount, tone: 'quiet' },
                    { name: 'Lost at the stop:', figure: money(posAtStop.loss), share: Math.min(posIn, posAtStop.loss) / posAccount, tone: 'accent' },
                  ]}
                  label={`${money(posIn)} of the ${money(posAccount)} account is in the position, and ${money(posAtStop.loss)} is lost at the stop`}
                />
              ) : undefined,
              rows: (
                <>
                  <PlainRow tall name="Most you could hold" value={`${count(posResult.maxShares)} ${posResult.maxShares === 1 ? 'share' : 'shares'}`} />
                  <SwitchRow
                    name="Show part shares"
                    second={posShares > 0 && posShares !== posExactShares ? `Rounded down from ${count(posExactShares)}` : undefined}
                    checked={posPartShares}
                    onChange={setPosPartShares}
                  />
                  <OpeningRow name="More results" second="Risk a trade, cost to buy and sell">
                    <ul>
                      <PlainRow tall name="Risk a trade" value={money(posResult.riskDollars)} />
                      {posAtStop && <PlainRow tall name="Cost to buy and sell" second="Lyra's estimate, no currency cost" value={money(posAtStop.cost.roundTripCost)} />}
                    </ul>
                  </OpeningRow>
                </>
              ),
              next: (
                <HandsOver
                  to="plan"
                  figures={{
                    account: posTyped.account ? posAccount : undefined,
                    riskPct: posTyped.risk ? posRisk : undefined,
                    prices: posTyped.entry ? { entry: posEntry, stop: posTyped.stop ? posStop : undefined } : undefined,
                  }}
                >
                  <Action href="/plan" wide>
                    Take this to a trade plan
                  </Action>
                </HandsOver>
              ),
            }
          }
        />
      )}

      {shown === 'cagr' && (
        <CalculatorStep
          name={CALCULATORS.cagr.name}
          focus={calculator}
          boxes={boxes('cagrStart', 'cagrEnd', 'cagrYears')}
          answer={
            cagrResult &&
            r72Result && {
              figure: (
                <HeadlineFigure
                  label="Growth a year"
                  value={formatPercent(cagrResult.cagr)}
                  note={r72Result.doublingTimeYears === null ? 'Doubling time: never at this rate (Rule of 72)' : `Doubles every ${years(Number(r72Result.doublingTimeYears.toFixed(1)))} at this rate (Rule of 72)`}
                />
              ),
              picture: <MoneyLine values={cagrLine} days={foot(0, cagrYears, yearWord)} label={`${formatWholeCurrency(cagrStart)} to ${formatWholeCurrency(cagrEnd)} over ${years(cagrYears)}, at ${formatPercent(cagrResult.cagr)} a year`} />,
              rows: explained('How the Rule of 72 works', ['Dividing 72 by the yearly growth rate estimates how many years an investment takes to double.', doublingSentence(cagrResult.annualGrowthRate * 100)]),
            }
          }
        />
      )}

      {shown === 'dca' && (
        <CalculatorStep
          name={CALCULATORS.dca.name}
          focus={calculator}
          boxes={boxes('dcaAmount', 'dcaPeriods', 'dcaCurrentPrice', 'dcaAveragePrice')}
          answer={
            dcaResult && {
              figure: (
                <HeadlineFigure
                  label="Average cost"
                  value={formatCurrency(dcaResult.averageCostPerUnit)}
                  change={`${dcaResult.gainLoss > 0 ? '+' : ''}${money(dcaResult.gainLoss)} (${formatSignedPercent(dcaResult.gainLossPercent)}) at the last price`}
                  tone={dcaResult.gainLoss > 0 ? 'up' : dcaResult.gainLoss < 0 ? 'down' : 'flat'}
                  note={`${count(dcaResult.totalUnits)} units for ${money(dcaResult.totalInvested)}`}
                />
              ),
              // The price each month with a mark on each purchase, and the average cost dashed across it.
              picture:
                dcaPrices.length > 1 ? (
                  <>
                    <MoneyLine
                      values={dcaPrices}
                      levels={[dcaResult.averageCostPerUnit]}
                      buys={dcaPrices.map((_, place) => place)}
                      days={foot(1, dcaPeriods, (month) => `Month ${month}`)}
                      label={`The price over ${dcaPeriods} months, ${formatCurrency(dcaPrices[0]!)} to ${formatCurrency(dcaCurrentPrice)}, with ${money(dcaAmount)} bought each month at an average cost of ${formatCurrency(dcaResult.averageCostPerUnit)}`}
                    />
                    <ul aria-label="Marks on the chart" className={KEYS}>
                      <li className={KEY}>
                        <PinShape kind="buy" />
                        Bought {money(dcaAmount)}
                      </li>
                      <li className={KEY}>
                        <span aria-hidden className="w-[16px] shrink-0 border-t-2 border-dashed border-ink-3" />
                        Average cost
                      </li>
                    </ul>
                  </>
                ) : undefined,
              rows: <PlainRow tall name="Worth now" value={money(dcaResult.currentValue)} />,
            }
          }
        />
      )}

      {shown === 'profit' && (
        <CalculatorStep
          name={CALCULATORS.profit.name}
          focus={calculator}
          boxes={boxes('profitEntry', 'profitShares', 'profitTarget', 'profitStop')}
          answer={
            profitResult && {
              figure: (
                <HeadlineFigure
                  label="Reward to risk"
                  value={profitResult.riskRewardRatio === null ? noProfitRatio : `${Number(profitResult.riskRewardRatio.toFixed(2))} to 1`}
                  note={profitResult.winRateRequired === null ? undefined : `Win ${formatPercent(profitResult.winRateRequired)} of the time to break even`}
                />
              ),
              // The stop, the entry and the target on one price line, with what each side comes to after costs.
              picture: (
                <PlanLine
                  buy={{ price: profitEntry, text: formatCurrency(profitEntry) }}
                  stop={loseAtStop === null ? null : { price: profitEntry * (1 - profitStop / 100), text: formatCurrency(profitEntry * (1 - profitStop / 100)) }}
                  target={{ price: profitResult.targetPrice, text: formatCurrency(profitResult.targetPrice) }}
                  loss={loseAtStop === null ? undefined : `-${money(loseAtStop)}`}
                  gain={`${profitResult.profitAtTarget < 0 ? '-' : '+'}${money(Math.abs(profitResult.profitAtTarget))}`}
                  gainIsLoss={profitResult.profitAtTarget < 0}
                  label={`Entry ${formatCurrency(profitEntry)} and target ${formatCurrency(profitResult.targetPrice)}: ${money(Math.abs(profitResult.profitAtTarget))} ${profitResult.profitAtTarget < 0 ? 'loss' : 'profit'} at the target after costs${loseAtStop === null ? '' : `, ${money(loseAtStop)} lost at the stop`}`}
                />
              ),
              rows: (
                <>
                  <PlainRow tall name="Cost to buy and sell" second="Lyra's estimate, no currency cost" value={money(profitResult.tradeCost)} />
                  {explained(
                    'How breaking even works',
                    profitResult.winRateRequired === null
                      ? [profitStop > 0 ? 'The cost to buy and sell uses up all this target makes, so even a win makes no money.' : 'Set a stop loss above 0% to see the win rate you need to break even.']
                      : [`If you win ${profitResult.winRateRequired.toFixed(1)}% of trades at this risk-reward ratio, you break even.`, 'The higher your win rate, the more profitable.'],
                  )}
                </>
              ),
            }
          }
        />
      )}
      </div>
      )}
      </div>
    </div>
  );
}
