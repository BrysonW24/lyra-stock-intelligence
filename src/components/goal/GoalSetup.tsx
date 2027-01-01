'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Flag } from 'lucide-react';
import { Action, EmptyState, HeadlineFigure, ListCard, Notice, PlainRow, RowActions, SourceLine, TextAction } from '@/components/ScreenKit';
import { ChartKeys } from '@/components/ScreenKitCharts';
import { Chips, DayField, HALF_DAY, Segmented, TextField, hasHalfDay } from '@/components/ScreenKitForms';
import { GoalPath } from '@/components/goal/GoalPath';
import { PICTURES_ROW_LINE, PICTURES_ROW_NAME, PICTURES_START_HREF } from '@/lib/goal-pictures-row';
import { CURRENCIES } from '@/lib/account';
import { placeGoalCard } from '@/lib/command-layout';
import { formatWholeMoney } from '@/lib/format';
import { formatRate, type GoalKind, type GoalPlan, type GoalRead } from '@/lib/goal';
import { monthWords, roundly } from '@/lib/goal-chart';
import { goalDays, pathPoints, readDraft, tidyBox, waysToLower, type GoalDraft, type GoalStart, type LowerWay } from '@/lib/goal-setup';

/** Where saving and clearing both land: the goal's card on Home, open. */
const HOME_CARD = '/?goal=1#goal';
type Box = 'target' | 'by' | 'haveNow' | 'addMonthly';
type Currency = (typeof CURRENCIES)[number];
type Answer = { ok?: boolean; error?: string; signIn: boolean } | null;
/** A save that has said nothing for this long is taken as no answer. Saving again is safe: it writes the same goal. */
const SAVE_WAIT_MS = 20_000;
const BOXES: Box[] = ['target', 'by', 'haveNow', 'addMonthly'];
const CARD = 'terminal-panel rounded-panel';

/** Sends one save. Null is no answer, which is not a "no". */
const ask = (url: string, init: RequestInit): Promise<Answer> =>
  fetch(url, { ...init, signal: AbortSignal.timeout(SAVE_WAIT_MS) })
    .then(async (res) => ({ ...((await res.json()) as { ok?: boolean; error?: string }), signIn: res.status === 401 }))
    .catch(() => null);

/** The currency the account holds now: its code, null for none, and undefined when it could not be read. */
const heldCurrency = (): Promise<string | null | undefined> =>
  fetch('/api/account', { cache: 'no-store', signal: AbortSignal.timeout(SAVE_WAIT_MS) })
    .then(async (res) => (res.ok ? ((await res.json()) as { account?: { profile?: { base_currency?: string | null } | null } }) : null))
    .then((body) => {
      if (!body?.account) return undefined;
      const code = body.account.profile?.base_currency;
      return typeof code === 'string' && /^[A-Z]{3}$/.test(code) ? code : null;
    })
    .catch(() => undefined);

/** The answer and its picture: what a figure needs, or what a rate would come to. */
export function GoalAnswer({ plan, read, plain = false }: { plan: GoalPlan; read: GoalRead; /** Drawn inside a card that is already there, so with none of its own. */ plain?: boolean }) {
  const card = plain ? '' : CARD;
  const money = (value: number) => formatWholeMoney(value, plan.currency);
  const points = pathPoints({ plan, read });
  const drawn = points && plan.targetDate && read.months && (read.status === 'needs' || read.status === 'stated' || read.status === 'additions_reach_it');
  if (!drawn) {
    return (
      <section aria-label="What it needs" className={`${card} grid gap-[4px] p-[16px]`}>
        <p className="text-body font-semibold text-ink">{read.lines[0]}</p>
        {read.lines.slice(1).map((line) => <p key={line} className="text-sub text-ink-2">{line}</p>)}
      </section>
    );
  }
  const figure =
    read.status === 'stated'
      ? { label: `${formatRate(plan.targetValue)} a year would come to`, value: money(roundly(read.endAmount!)), note: `By ${monthWords(plan.targetDate!)}, if every year matched it` }
      : read.status === 'needs'
        ? { label: "This target needs, from today's money", value: `${formatRate(read.yearlyPct!)} a year`, note: `Growth has to add ${money(read.fromGrowth!)}` }
        : { label: "This target needs, from today's money", value: 'No growth', note: 'What you add reaches it' };
  return (
    <section aria-label="What it needs" className={card || undefined}>
      <div className="px-[16px] pb-[8px] pt-[12px]"><HeadlineFigure {...figure} /></div>
      <GoalPath points={points} startDay={plan.startDate} endDay={plan.targetDate!} months={read.months!} currency={plan.currency} />
      <div className="px-[16px] pb-[12px]">
        <ChartKeys
          label="What the lines are"
          keys={[
            { name: read.status === 'stated' ? `Path at ${formatRate(plan.targetValue)} a year` : `Path to ${money(plan.targetValue)}`, slot: 'index' },
            { name: 'What you put in', value: money(read.paidIn!), slot: 'own' },
          ]}
        />
      </div>
    </section>
  );
}

export function LowerIt({ ways, onPick }: { ways: LowerWay[]; onPick: (way: LowerWay) => void }) {
  if (!ways.length) return null;
  return (
    <ListCard title={ways.length === 2 ? 'Two ways to lower it' : 'One way to lower it'}>
      {ways.map((way) => (
        <PlainRow key={way.name} tall chevron strong name={way.name} second={way.second} value={way.yearlyPct} valueNote="a year" onClick={() => onPick(way)} />
      ))}
    </ListCard>
  );
}

interface GoalSetupProps {
  initial: GoalDraft;
  /** The account's currency. Null where it has none: the form asks for it, and saves it before the goal. */
  currency: string | null;
  /** What the boxes open on in each currency, for an account with none yet. */
  starts?: Partial<Record<string, GoalStart>>;
  /** The reader's day, for the picture. */
  today: string;
  /** The day of the month the saved goal adds on. Null for a first goal, which adds on the day it is saved. */
  additionDay: number | null;
  /** Whether there is a goal to clear. */
  saved: boolean;
  /** What the filled Have now leaves out. */
  haveNowNote?: string | null;
  /** Where the prices behind the filled Have now are from. */
  haveNowFrom?: string | null;
}

/** Set a goal, as goal-setup-v3.html draws it: the answer and its picture over the four boxes; beside them on a laptop. */
export function GoalSetup({ initial, currency, starts, today, additionDay, saved, haveNowNote = null, haveNowFrom = null }: GoalSetupProps) {
  const router = useRouter();
  const [draft, setDraft] = useState(initial);
  // The account's currency, and the one picked here where it has none.
  const [own, setOwn] = useState(currency);
  const [picked, setPicked] = useState<Currency | null>(null);
  const inUse = own ?? picked;
  // What the boxes were filled with, in the currency in use. It follows the account's own once that is found at the save.
  const start: GoalStart = (currency === null && inUse && starts?.[inUse]) || { initial, haveNowNote, haveNowFrom };
  // A box says what is wrong once the reader leaves it, never halfway through a word.
  const [left, setLeft] = useState<Box[]>([]);
  const [halfDay, setHalfDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ headline: string; lines: string[]; signIn?: boolean } | null>(null);
  const now = inUse ? readDraft(draft, today, inUse) : null;
  const plan = now?.state === 'plan' ? now : null;
  const errors = now?.state === 'waiting' ? now.errors : {};
  const wrong = (box: Box) => (left.includes(box) ? errors[box] : undefined);
  const rate = draft.kind === 'yearly_rate';

  const change = (next: Partial<GoalDraft>) => {
    setDraft((was) => ({ ...was, ...next }));
    setFailed(null);
  };
  const leave = (name: Box) => {
    if (!inUse || !draft[name].trim()) return;
    setLeft((was) => (was.includes(name) ? was : [...was, name]));
    setDraft((was) => ({ ...was, [name]: tidyBox(name, was, inUse) }));
  };
  /** A box still as it was filled takes what the account holds, in this currency. One the reader typed in keeps their figure. */
  const pick = (code: Currency) => {
    const next = starts?.[code]?.initial;
    setPicked(code);
    setFailed(null);
    setDraft((was) => {
      const filled = { ...was };
      for (const name of BOXES) {
        filled[name] = next && was[name] === start.initial[name] && (name !== 'target' || was.kind === next.kind) ? next[name] : tidyBox(name, was, code);
      }
      return filled;
    });
  };
  const box = (name: Box) => ({
    value: draft[name],
    onChange: (value: string) => change({ [name]: value }),
    error: wrong(name) ?? (name === 'target' && left.length === BOXES.length && !draft.target.trim() ? (rate ? 'Enter a yearly rate, like 8.' : 'Enter an amount, like 250,000.') : undefined),
    input: { autoComplete: 'off', onBlur: () => leave(name) },
    // A yearly rate is the one box that is not money.
    money: name !== 'target' || !rate,
    compact: true,
  });

  const send = async (init: RequestInit, then: string, first = false) => {
    setBusy(true);
    setFailed(null);
    const answer = await ask('/api/account/goal', init);
    if (answer?.ok) {
      // A reader who arranged their own Home gets the goal card where the way to set a goal was.
      if (first) placeGoalCard();
      router.push(then);
      router.refresh();
      return;
    }
    setBusy(false);
    // Only a refusal in the route's own words is a "no". Without them, or with no answer, it may have been saved.
    setFailed(answer?.error ? { headline: 'That did not save', lines: [answer.error, 'Nothing changed.'], signIn: answer.signIn } : { headline: 'No answer came back', lines: ['Lyra can\'t tell whether that saved.'] });
  };
  const save = async () => {
    setLeft(BOXES);
    if (!plan || !inUse) return;
    // A currency is saved only where the account has none. One already saved is never changed from here.
    if (own === null) {
      setBusy(true);
      setFailed(null);
      // Asked again at the save: the account may have been given one on another page since this one opened.
      const held = await heldCurrency();
      if (held && held !== inUse) {
        // An amount is never moved to another currency by changing its letters. A box still as Lyra filled it takes
        // what the account holds in its own currency, or is left empty. Only a figure the reader typed keeps its number.
        const next = starts?.[held]?.initial;
        setOwn(held);
        setDraft((was) => {
          const inHeld = { ...was };
          for (const name of BOXES) {
            if (was[name] !== start.initial[name]) inHeld[name] = tidyBox(name, was, held);
            else if (next && (name !== 'target' || was.kind === next.kind)) inHeld[name] = next[name];
            // A date and a yearly rate have no currency to get wrong.
            else inHeld[name] = name === 'by' || (name === 'target' && was.kind === 'yearly_rate') ? was[name] : '';
          }
          return inHeld;
        });
        setBusy(false);
        setFailed({ headline: `Your account's currency is ${held}.`, lines: ['The amounts are now in it.', 'Check them, then save.'] });
        return;
      }
      const kept = held ? { ok: true, signIn: false } : held === null ? await ask('/api/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseCurrency: inUse }) }) : null;
      if (!kept?.ok) {
        setBusy(false);
        setFailed({ headline: 'Your goal was not saved.', lines: ['Your currency could not be saved first.'], signIn: kept?.signIn });
        return;
      }
      setOwn(inUse);
    }
    const day = new Date();
    // The reader's own calendar day, as the route asks.
    const startDate = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const { kind, targetValue, targetDate, startAmount, monthlyAddition } = plan.plan;
    await send({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, targetValue, targetDate, startAmount, startDate, monthlyAddition, additionDay: additionDay ?? day.getDate() }) }, HOME_CARD, !saved);
  };

  return (
    <div className="grid gap-[16px] lg:grid-cols-[3fr_2fr] lg:items-start">
      <div className="grid min-w-0 gap-[16px]">
        {failed ? (
          <Notice kind="trouble" headline={failed.headline} lines={[...failed.lines, failed.signIn ? 'Your answers stay here until you leave this page.' : 'Your answers are still here.']} link={failed.signIn ? { label: 'Sign in', href: '/auth/login' } : undefined} />
        ) : plan ? (
          <GoalAnswer plan={plan.plan} read={plan.read} />
        ) : (
          <section className={CARD}><EmptyState icon={Flag} group="research" line={!inUse ? 'Choose your currency to start' : rate ? 'Enter a yearly rate and a date to see what it comes to' : 'Enter a target and a date to see what it needs'} /></section>
        )}
        {plan?.read.highLines.length && !failed ? <Notice kind="caution" headline={plan.read.highLines[0]!} lines={plan.read.highLines.slice(1)} /> : null}
        {plan && !failed ? <LowerIt ways={waysToLower(plan.plan)} onPick={(way) => change(way.fill)} /> : null}
        {/* One row under the answer (goal-teach-b-v3.html, frame 0). The pictures use the goal as saved, so before the first save they run on an example and say so. */}
        {plan && !failed ? (
          <ListCard>
            <PlainRow name={PICTURES_ROW_NAME} second={PICTURES_ROW_LINE} href={PICTURES_START_HREF} chevron />
          </ListCard>
        ) : null}
      </div>
      <form
        className="grid min-w-0 gap-[16px]"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (hasHalfDay(event.currentTarget)) setHalfDay(true);
          else void save();
        }}
      >
        <div className={`${CARD} grid gap-[16px] p-[16px]`}>
          {/* The same question setup asks, so a first goal never means leaving this page. It goes once the currency is saved. */}
          {own === null ? (
            <div className="grid gap-[8px]">
              <div className="grid gap-[2px] text-sub text-ink-2">
                <p>Your goal needs a currency, and Lyra does not guess one.</p>
                <p>It becomes your account&apos;s currency.</p>
              </div>
              <Chips<Currency> label="Your currency" value={picked} onChange={pick} options={CURRENCIES.map((code) => ({ value: code, label: code }))} />
            </div>
          ) : null}
          <fieldset disabled={!inUse} className="grid min-w-0 gap-[16px]">
            <Segmented<GoalKind>
              label="What you are aiming for"
              value={draft.kind}
              // A figure is not a rate, so the box starts again.
              onChange={(kind) => kind !== draft.kind && change({ kind, target: '' })}
              options={[{ value: 'amount', label: 'A dollar amount' }, { value: 'yearly_rate', label: 'A growth rate' }]}
            />
            <div data-stack className="grid grid-cols-2 items-start gap-[12px]">
              <TextField label={rate ? 'Growth a year' : 'Target'} placeholder={rate ? 'e.g. 8%' : 'e.g. 250,000'} inputMode="decimal" {...box('target')} />
              <DayField
                label="By"
                value={draft.by}
                {...goalDays(today)}
                onChange={(by) => {
                  setHalfDay(false);
                  change({ by });
                }}
                onLeave={(half) => {
                  setHalfDay(half);
                  leave('by');
                }}
                error={halfDay ? HALF_DAY : wrong('by')}
              />
              <TextField label="Have now" placeholder="e.g. 5,000" inputMode="decimal" {...box('haveNow')} />
              <TextField label={<>Monthly <span className="text-small font-normal text-ink-3">(optional)</span></>} placeholder="e.g. 500" inputMode="decimal" {...box('addMonthly')} />
            </div>
          </fieldset>
          {start.haveNowNote && draft.haveNow === start.initial.haveNow ? <p className="text-small text-ink-3">{start.haveNowNote}</p> : null}
          {start.haveNowFrom && draft.haveNow === start.initial.haveNow ? <p data-have-now-from className="text-small text-ink-3">{start.haveNowFrom}</p> : null}
        </div>
        <Action type="submit" wide disabled={busy || !inUse}>{busy ? 'Saving' : failed ? 'Try again' : 'Save goal'}</Action>
        {saved ? <RowActions><TextAction label="Clear goal" disabled={busy} onClick={() => void send({ method: 'DELETE' }, HOME_CARD)} /></RowActions> : null}
        <SourceLine words="The path is arithmetic, not a forecast · Lyra never moves money · Research, not advice" />
      </form>
    </div>
  );
}
