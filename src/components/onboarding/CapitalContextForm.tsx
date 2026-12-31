'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CapitalContext } from '@/lib/onboarding';
import { CircleAlert, Coins, Cpu, GraduationCap, RefreshCw, Shield, TrendingUp } from 'lucide-react';
import { Action, Notice, SourceLine, TextAction, type TileGroup } from '@/components/ScreenKit';
import { Sentences } from '@/components/Sentences';
import { currencySign } from '@/lib/format';
import { heldAndCash } from '@/lib/held-and-cash';
import { Chips, ChoiceList, Sheet, SwitchRow } from '@/components/ScreenKitForms';
import { HeldAndCashCard, LargestAgainstLimit } from './MoneyPictures';
import { AnswerRow } from './AnswerRow';
import { SetupCard, SetupScreen, SetupTitle, useLaptop, useTitleFocus } from './SetupScreen';
import { useHeldBook } from './use-held-book';
import { Toggle } from '@/components/Toggle';

interface CapitalContextFormProps {
  capital: CapitalContext;
  onChange: (capital: CapitalContext) => void;
  onNext: () => void;
  onClose?: () => void;
  /**
   * The saved currency could not be read, so none is shown until the reader picks one. `ask` says so
   * beside it; `blank` says nothing, for a visit whose saved answers could not be read at all.
   */
  currencyUnread?: 'ask' | 'blank';
  /** An amount typed here has no currency beside it yet: Continue asks for one instead of going on. */
  needsCurrency?: boolean;
  saving?: boolean;
  deviceOnly?: boolean;
  /** The last save did not go through, in the words for it. `again` turns Done into Try again. */
  failed?: { headline: string; lines?: string[]; again?: boolean };
}

/** The most a money box takes. Past this a figure is a slip of the hand, not a balance. */
export const MONEY_CEILING = 1_000_000_000;

const grouped = (n?: number) => (n == null ? '' : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
const plain = (n?: number) => (n == null ? '' : String(n));

/**
 * What one edit of a money box means. The box keeps exactly what is typed, so nothing changes under
 * the reader's hands: it used to strip everything but digits, which turned 12.345 into 12,345, 1,5
 * into 15 and -100 into 100 without a word (audit V5-022). An edit that cannot be an amount is
 * refused, and the reason is said beside the box.
 */
export function readMoney(typed: string): { ok: true; text: string; value: number | undefined } | { ok: false; why: string } {
  let text = typed.replace(/[\s$£€]/g, '');
  if (text === '') return { ok: true, text: '', value: undefined };
  // A whole grouped figure, as pasted: 12,345 or 1,234,567.50.
  if (/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(text)) text = text.replace(/,/g, '');
  if (text.includes('-')) return { ok: false, why: 'An amount cannot be negative.' };
  if (!/^[\d.,]*$/.test(text)) return { ok: false, why: 'Numbers only.' };
  if (text.includes(',')) return { ok: false, why: 'Leave out commas: they are added for you. Use a full stop for cents.' };
  if (!/^\d*\.?\d{0,2}$/.test(text)) return { ok: false, why: 'Amounts go to two decimal places.' };
  const value = text === '.' ? undefined : Number(text);
  if (value !== undefined && value > MONEY_CEILING) return { ok: false, why: `The most this box takes is ${grouped(MONEY_CEILING)}.` };
  return { ok: true, text, value };
}

const CURRENCY_SIGN: Record<string, string> = { GBP: '£', EUR: '€' };

/** The currency's own sign in front of a figure: A$5,000, US$500, £20. None ('') has no sign. */
const signFor = (currency?: string) => (currency ? currencySign(currency) : '');

const labelClass = 'text-xs font-semibold uppercase tracking-[0.14em] text-ink-3';
const moneyInputClass =
  'h-11 lg:h-8 w-full rounded-cell border border-line-strong bg-panel pl-16 pr-3 font-mono text-[13px] tabular-nums text-ink-title placeholder:text-ink-dim outline-none focus:border-accent/50';

/**
 * Money input. While it has focus it shows what was typed; on leaving it the figure is grouped in
 * thousands. The code and sign in front follow the account currency. A setup question (`question`)
 * draws it as onboarding-money.html does: an empty box shows only its example, and a figure carries its
 * currency's sign once the box is left ("A$5,000").
 */
function MoneyInput({ value, onChange, onValidityChange, currency, question }: { question?: string; value?: number; onChange: (v?: number) => void; onValidityChange: (invalid: boolean) => void; currency?: string }) {
  const noteId = useId();
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(plain(value));
  const [why, setWhy] = useState<string | null>(null);

  // A figure set from outside (a saved answer arriving) shows as soon as the box is not being typed in.
  useEffect(() => {
    if (!focused) setText(plain(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div>
      <div className="relative">
        {!question && currency !== '' && (
          <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-ink-dim">
            {currency ?? 'AUD'} {CURRENCY_SIGN[currency ?? ''] ?? '$'}
          </span>
        )}
        <input
          aria-label={question}
          type="text"
          inputMode="decimal"
          className={question
            ? `h-[48px] w-full min-w-0 rounded-control bg-panel px-[12px] text-body tabular-nums text-ink outline-none focus:border-[1.5px] focus:border-blue focus:ring-4 focus:ring-blue-tint ${why ? 'border-[1.5px] border-negative' : 'border border-line-strong'}`
            : moneyInputClass}
          placeholder={question === 'Added each month' ? 'e.g. 500' : question ? 'e.g. 5,000' : 'e.g. 5000'}
          aria-invalid={why ? true : undefined}
          aria-describedby={why ? noteId : undefined}
          value={why ? text : focused ? text : question && value != null ? `${signFor(currency)}${grouped(value)}` : grouped(value)}
          onFocus={() => {
            if (!why) setText(plain(value));
            setFocused(true);
          }}
          onBlur={() => {
            setFocused(false);
          }}
          onChange={(e) => {
            const read = readMoney(e.target.value);
            setText(e.target.value);
            if (!read.ok) {
              setWhy(read.why);
              onValidityChange(true);
              return;
            }
            setText(read.text);
            setWhy(null);
            onValidityChange(false);
            onChange(read.value);
          }}
        />
      </div>
      {why && (
        <p id={noteId} role="alert" className="mt-[4px] text-xs leading-snug text-negative">
          {why}
        </p>
      )}
    </div>
  );
}

const CURRENCIES = [
  ['AUD', 'Australian dollar'], ['USD', 'US dollar'], ['GBP', 'British pound'],
  ['EUR', 'Euro'], ['CAD', 'Canadian dollar'], ['NZD', 'New Zealand dollar'],
];

/**
 * The rows onboarding-money-v3.html draws, with its tiles. It draws the two incomes as one row that asks which kind, and
 * has no row for the last one here, which stays because readers have saved it and Ask and What Lyra knows read it back.
 */
const INCOME = 'income';
const OUTCOMES: Array<{ value: string; label: string; second?: string; icon: typeof Coins; group?: TileGroup }> = [
  { value: 'portfolio_growth', label: 'Portfolio growth', icon: TrendingUp, group: 'discover' },
  { value: INCOME, label: 'Income', second: 'From trading or dividends', icon: Coins, group: 'practice' },
  { value: 'capital_preservation', label: 'Keeping what I have', icon: Shield },
  { value: 'learning_discipline', label: 'Learning and discipline', icon: GraduationCap, group: 'learn' },
  { value: 'high_growth_tech', label: 'High-growth tech exposure', icon: Cpu, group: 'discover' },
];
const INCOMES = [{ value: 'income_from_trading', label: 'Trading' }, { value: 'dividend_income', label: 'Dividends' }];
const isIncome = (outcome?: string | null) => INCOMES.some(({ value }) => value === outcome);

export function CapitalContextForm(props: CapitalContextFormProps) {
  const { capital, onChange, currencyUnread } = props;
  const [limits, setLimits] = useState(false);
  // The outcome list takes its name from the heading above it, so "What you want most" is said once.
  const outcomeHeading = useId();
  const [currencies, setCurrencies] = useState(false);
  /** Income was tapped and no kind of it is chosen yet. */
  const [incomeAsked, setIncomeAsked] = useState(false);
  const incomeNote = useId();
  const sideBySide = useLaptop();
  const title = useTitleFocus(limits && !sideBySide ? 'limits' : 'money');
  const book = useHeldBook({ wanted: Boolean(props.onClose), onDevice: Boolean(props.deviceOnly) });
  const [invalidFields, setInvalidFields] = useState<Record<string, boolean>>({});
  const onValidityChange = (field: string) => (invalid: boolean) =>
    setInvalidFields((current) => ({ ...current, [field]: invalid }));
  const hasInvalidField = Object.values(invalidFields).some(Boolean);
  const handleChange = <K extends keyof CapitalContext>(key: K, value: CapitalContext[K]) => {
    onChange({ ...capital, [key]: value });
  };

  /** What the amounts are shown in: '' while the saved currency is unread and none is picked. */
  const currency = capital.baseCurrency || (currencyUnread ? '' : 'AUD');

  // Presses of Continue that were turned back for want of a currency. Each one moves focus to the choice.
  const [asked, setAsked] = useState(0);
  const chooser = useRef<HTMLDivElement | null>(null);
  const currencyNote = useId();
  useEffect(() => {
    if (asked) chooser.current?.querySelector<HTMLElement>('select, button')?.focus();
  }, [asked]);
  const onNext = () => {
    if (!props.needsCurrency) return props.onNext();
    setLimits(false);
    setAsked((times) => times + 1);
  };
  const note = currencyUnread === 'ask' && !currency && (
    <p key={asked} id={currencyNote} role={asked ? 'alert' : undefined} className={`text-xs leading-snug ${asked ? 'text-negative' : 'text-ink-2'}`}>
      Your saved currency could not be read, so choose the one your amounts are in.
    </p>
  );

  // Commit the AUD default on mount so an untouched select still persists a base currency (the
  // trade guard reads it). Without this, an unchanged select would leave it undefined -> stuck at USD.
  // Never where the saved currency could not be read: that AUD would stand for one nobody knows.
  useEffect(() => {
    if (!capital.baseCurrency && !currencyUnread) onChange({ ...capital, baseCurrency: 'AUD' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (props.onClose) {
    const { onClose, saving, failed } = props;
    const more = !currency || currency === 'AUD' || currency === 'USD';
    function pick(code: string) {
      handleChange('baseCurrency', code);
      setCurrencies(false);
    }
    function want(outcome: string | null) {
      setIncomeAsked(outcome === INCOME);
      // null, not undefined: a cleared outcome has to reach the save, or the saved one comes back.
      handleChange('primaryOutcome', outcome === INCOME ? null : outcome);
    }
    const money = (key: 'cashAvailable' | 'monthlyContribution' | 'defaultTradeAmount', label: string) => (
      <label className="grid min-w-0 gap-[4px]">
        <span className="text-sub font-semibold text-ink">{label}</span>
        <MoneyInput question={label} currency={currency} value={capital[key]}
          onChange={(v) => handleChange(key, v)} onValidityChange={onValidityChange(key)} />
      </label>
    );
    const amountsWrong = Boolean(invalidFields.cashAvailable || invalidFields.monthlyContribution);
    const tradeWrong = Boolean(invalidFields.defaultTradeAmount && capital.simulationEnabled);
    const income = incomeAsked || isIncome(capital.primaryOutcome);
    const noKind = income && !isIncome(capital.primaryOutcome);
    const last = limits || sideBySide;
    const wrong = sideBySide ? amountsWrong || tradeWrong : limits ? tradeWrong : amountsWrong;
    // Nothing typed is a fair answer here, so Continue stays open and quiet. A box to fix makes it quiet too.
    const quiet = wrong || (!last && capital.cashAvailable == null && capital.monthlyContribution == null);
    const button = (
      <Action block quiet={quiet} disabled={wrong || saving} waits={last && noKind ? incomeNote : undefined}
        onClick={last || props.needsCurrency ? onNext : () => setLimits(true)}>
        {last && failed?.again && !saving ? <RefreshCw aria-hidden size={16} /> : null}
        {saving ? 'Saving…' : !last ? 'Continue' : failed?.again ? 'Try again' : 'Done'}
      </Action>
    );
    return (
      <SetupScreen label="Your money" step={last ? 2 : 1} of={2} wide close={onClose} saving={saving}
        back={limits && !sideBySide ? () => setLimits(false) : undefined}>
        {failed ? <Notice kind="trouble" icon={CircleAlert} headline={failed.headline} lines={failed.lines} /> : null}
        <div className="grid min-w-0 gap-[12px] xl:grid-cols-2 xl:items-start xl:gap-[16px]">
          <div hidden={limits && !sideBySide}>
            <div className="grid min-w-0 gap-[12px]">
              <SetupTitle title="How much to invest?" titleRef={limits && !sideBySide ? undefined : title}>
                <Sentences plain headline="Optional." lines={['Used for what-if sums only.']} />
              </SetupTitle>
              <section aria-label="Your amounts" className="terminal-panel grid min-w-0 gap-[12px] rounded-panel p-[16px]">
                <div className="grid gap-[4px]">
                  <div ref={chooser} className="flex flex-wrap items-center gap-2" role="group" aria-label="Account currency" aria-describedby={note ? currencyNote : undefined}>
                    <Chips label="Currency" value={currency} options={[{ value: 'AUD', label: 'AUD' }, { value: 'USD', label: 'USD' }]} onChange={pick} />
                    <button type="button" aria-haspopup="dialog" aria-pressed={!more} onClick={() => setCurrencies(true)}
                      className={`min-h-11 rounded-full border px-4 text-sm ${more ? 'border-line-strong bg-panel text-ink-2' : 'border-transparent bg-blue-tint font-semibold text-blue-info'}`}>
                      {more ? '4 more' : currency}
                    </button>
                  </div>
                  {note}
                </div>
                {money('cashAvailable', 'Cash available')}
                {money('monthlyContribution', 'Added each month')}
              </section>
              <Sheet open={currencies} title="Currency" onClose={() => setCurrencies(false)}>
                <ul>
                  {CURRENCIES.map(([code, name]) =>
                    <AnswerRow key={code} name={code} second={name} picked={currency === code} onClick={() => pick(code)} />)}
                </ul>
              </Sheet>
              <HeldAndCashCard sum={amountsWrong ? null : heldAndCash(book, currency, capital.cashAvailable)} currency={currency} cash={capital.cashAvailable ?? 0} prices={book?.prices} />
              {last ? null : button}
              {/* Drawn on the first screen alone. */}
              {limits && !sideBySide ? null : <SourceLine words={`Lyra never moves money · ${props.deviceOnly ? 'Saved on this device' : 'Saved to your account'}`} />}
            </div>
          </div>
          <div hidden={!last}>
            <div className="grid min-w-0 gap-[12px]">
              {/* True: Lyra marks a holding over this share of the book "concentrated" (portfolio-actions.ts). */}
              <SetupCard main={!sideBySide} title="The most in one holding?" titleRef={limits && !sideBySide ? title : undefined} sub="Lyra flags a holding that grows past this">
                <div className="grid gap-[12px] px-[16px] pb-[12px]">
                  <Chips label="Maximum position size" value={String(capital.maxPositionSizePct ?? '')}
                    options={[5, 10, 15, 20].map((pct) => ({ value: String(pct), label: `${pct}%` }))}
                    onChange={(pct) => handleChange('maxPositionSizePct', capital.maxPositionSizePct === Number(pct) ? undefined : Number(pct))} />
                  <LargestAgainstLimit largest={book?.largest ?? null} limit={capital.maxPositionSizePct ?? undefined} prices={book?.prices} />
                </div>
              </SetupCard>
              <SetupCard title="What you want most" titleId={outcomeHeading}
                end={capital.primaryOutcome || income ? <TextAction label="Clear outcome" onClick={() => want(null)} /> : undefined}>
                <ChoiceList label="What you want most" labelledBy={outcomeHeading} choices={OUTCOMES} mark="pick"
                  value={income ? INCOME : (capital.primaryOutcome ?? null)} onChange={want} />
                {income ? (
                  <div className="grid gap-[4px] border-t border-line px-[16px] py-[12px]">
                    <p id={incomeNote} className="text-sub text-ink-2">{noKind ? 'Choose which kind of income' : 'Income from'}</p>
                    <Chips label="Income from" value={capital.primaryOutcome ?? null} options={INCOMES} onChange={(kind) => handleChange('primaryOutcome', kind)} />
                  </div>
                ) : null}
              </SetupCard>
              <section aria-label="Simulations" className="terminal-panel rounded-panel px-[16px]">
                <ul>
                  <SwitchRow name="Enable portfolio simulations" checked={!!capital.simulationEnabled} onChange={(enabled) => {
                    if (!enabled) onValidityChange('defaultTradeAmount')(false);
                    handleChange('simulationEnabled', enabled);
                  }} />
                </ul>
                {capital.simulationEnabled ? <div className="pb-[16px]">{money('defaultTradeAmount', 'Default trade amount')}</div> : null}
              </section>
              {last ? button : null}
            </div>
          </div>
        </div>
      </SetupScreen>
    );
  }

  return (
    <div data-setup-form className="space-y-2.5">
      <p className="text-xs leading-snug text-ink-2">Optional - these personalise your portfolio simulations.</p>

      {/* 2-up grid: fills the horizontal space and halves the vertical footprint. */}
      <div className="grid gap-2.5 md:grid-cols-2">
        <div ref={chooser} className="grid content-start gap-1">
          <label className="grid content-start gap-1">
            <span className={labelClass}>
              Account currency <span className="font-normal lowercase tracking-normal text-ink-dim">· your cash is held in this</span>
            </span>
            <select
              className="h-11 lg:h-8 rounded-cell border border-line-strong bg-panel px-3 text-[13px] text-ink-title outline-none focus:border-accent/50"
              value={currency}
              aria-describedby={note ? currencyNote : undefined}
              onChange={(e) => handleChange('baseCurrency', e.target.value)}
            >
              {!currency && <option value="" disabled>Choose a currency</option>}
              {/* A saved currency outside these six is shown as it is: with no option of its own the box would read AUD. */}
              {currency && !CURRENCIES.some(([code]) => code === currency) && <option value={currency}>{currency}</option>}
              <option value="AUD">AUD - Australian dollar</option>
              <option value="USD">USD - US dollar</option>
              <option value="GBP">GBP - British pound</option>
              <option value="EUR">EUR - Euro</option>
              <option value="CAD">CAD - Canadian dollar</option>
              <option value="NZD">NZD - New Zealand dollar</option>
            </select>
          </label>
          {note}
        </div>

        <label className="grid content-start gap-1">
          <span className={labelClass}>Cash available</span>
          <MoneyInput value={capital.cashAvailable} onChange={(v) => handleChange('cashAvailable', v)} onValidityChange={onValidityChange('cashAvailable')} currency={currency} />
        </label>

        <label className="grid content-start gap-1">
          <span className={labelClass}>Monthly contribution</span>
          <MoneyInput value={capital.monthlyContribution} onChange={(v) => handleChange('monthlyContribution', v)} onValidityChange={onValidityChange('monthlyContribution')} currency={currency} />
        </label>

        <div className="grid content-start gap-1">
          <span className={labelClass}>
            Max position size <span className="font-normal lowercase tracking-normal text-ink-dim">· most per stock</span>
          </span>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {[5, 10, 15, 20].map((pct) => (
              <button
                key={pct}
                onClick={() => handleChange('maxPositionSizePct', pct)}
                type="button"
                className={`h-11 lg:h-8 rounded-cell text-[13px] font-semibold transition ${
                  capital.maxPositionSizePct === pct
                    ? 'border border-accent bg-accent-tint/80 text-accent'
                    : 'border border-line-strong bg-panel text-ink-3 hover:border-line-hair'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        <label className="grid content-start gap-1">
          <span className={labelClass}>Primary outcome</span>
          <select
            className="h-11 lg:h-8 rounded-cell border border-line-strong bg-panel px-3 text-[13px] text-ink-title outline-none focus:border-accent/50"
            value={capital.primaryOutcome || ''}
            onChange={(e) => handleChange('primaryOutcome', e.target.value || null)}
          >
            <option value="">Select an outcome...</option>
            <option value="portfolio_growth">Portfolio growth</option>
            <option value="income_from_trading">Income from trading</option>
            <option value="dividend_income">Dividend income</option>
            <option value="capital_preservation">Capital preservation</option>
            <option value="learning_discipline">Learning &amp; discipline</option>
            <option value="high_growth_tech">High-growth tech exposure</option>
          </select>
        </label>
      </div>

      <div className="overflow-hidden rounded-cell border border-line-strong bg-panel">
        <div className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-ink">Enable portfolio simulations</p>
            <p data-sim-note className="text-xs leading-snug text-ink-3">Run what-if scenarios with trade amounts.</p>
          </div>
          <Toggle
            checked={Boolean(capital.simulationEnabled)}
            onChange={(v) => handleChange('simulationEnabled', v)}
            label="Enable portfolio simulations"
          />
        </div>

        {capital.simulationEnabled && (
          <label className="grid gap-1 border-t border-line px-3 py-2">
            <span className={labelClass}>Default trade amount</span>
            <MoneyInput value={capital.defaultTradeAmount} onChange={(v) => handleChange('defaultTradeAmount', v)} onValidityChange={onValidityChange('defaultTradeAmount')} currency={currency} />
          </label>
        )}
      </div>

      <button
        data-setup-primary
        type="button"
        onClick={onNext}
        disabled={hasInvalidField}
        className="min-h-[44px] w-full rounded-cell bg-[image:var(--lyra-cta-gradient)] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_10px_24px_-10px_rgba(67,209,139,0.55)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Continue
      </button>
    </div>
  );
}

/** Your money while the saved answers are read: its title, its bars and the boxes' outlines, none of them a figure. */
export function MoneyReading({ onClose }: { onClose: () => void }) {
  return (
    <SetupScreen label="Your money" step={1} of={2} wide close={onClose}>
      <div className="grid min-w-0 gap-[12px] xl:grid-cols-2 xl:items-start xl:gap-[16px]">
        <div className="grid min-w-0 gap-[12px]">
          <SetupTitle title="How much to invest?" />
          <div className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
            <p role="status" className="sr-only">Reading your saved answers</p>
            {['w-[70%]', 'w-full', 'w-full', 'w-full'].map((width, box) => <div key={box} aria-hidden className={`h-11 rounded-control bg-well ${width}`} />)}
          </div>
        </div>
      </div>
    </SetupScreen>
  );
}
