'use client';

/**
 * The reader's two limits, each with where they are today and the choice right under it (goal-everything-v3.html, frame
 * 5): the most in one share, and the deepest fall they would sit through. Lyra flags both and never trades.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { SKELETON } from '@/components/phone/Figure';
import { useFallLimit } from '@/components/portfolio/useFallLimit';
import { HeadlineFigure, Notice, TextAction } from '@/components/ScreenKit';
import { Segmented } from '@/components/ScreenKitForms';
import { RangeBar, RangeKey } from '@/components/ScreenKitPlan';
import { deepestSince, holdingsFall } from '@/lib/below-peak';
import { dayOf } from '@/lib/fall-card';
import { displaySymbol } from '@/lib/format';
import type { NameShare } from '@/lib/goal-pictures';
import { alongBar, LIMIT_AT, overLimit, sizePct } from '@/lib/goal-size';
import { holdingsKey } from '@/lib/request-holding-actions';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { OneNameLimit } from '@/lib/size-limit';
import type { PortfolioHolding } from '@/types/scanner';

/** The same four setup asks with, and the drawing's three. A limit typed elsewhere can be another number: none is then pressed. */
const SHARES = [5, 10, 15, 20];
const FALLS = [10, 20, 30];
const optionsOf = (pcts: number[]) => pcts.map((pct) => ({ value: String(pct), label: `${pct}%` }));
const CARD = 'terminal-panel grid min-w-0 gap-[12px] rounded-panel p-[16px]';

async function saveShareLimit(pct: number): Promise<string[] | null> {
  try {
    const response = await fetch('/api/onboarding', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ capital: { maxPositionSizePct: pct } }) });
    const body = (await response.json()) as { ok?: boolean };
    return response.ok && body.ok ? null : ['That did not save.', 'Try again.'];
  } catch {
    // No answer is not a "no": it may have been saved before the connection went.
    return ['No answer came back.', 'Open this page again to see what is saved.'];
  }
}

/**
 * One choice, drawn as soon as it is pressed. Presses are saved one after another, so the last one pressed is the last
 * one kept. One that did not save goes back to what is saved, and that is said.
 */
function useChoice(save: (pct: number) => Promise<string[] | null>) {
  const router = useRouter();
  const [pressed, setPressed] = useState<number | null>(null);
  const [wrong, setWrong] = useState<string[] | null>(null);
  const turn = useRef(0);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const choose = useCallback((pct: number) => {
    const mine = ++turn.current;
    setPressed(pct);
    setWrong(null);
    line.current = line.current.then(async () => {
      const problem = await save(pct);
      // Pages already opened hold the old limit: going back to one reads it again.
      if (!problem) router.refresh();
      if (turn.current !== mine) return;
      setPressed(null);
      setWrong(problem);
    });
  }, [router, save]);
  return { pressed, wrong, choose };
}

const NotSaved = ({ wrong }: { wrong: string[] | null }) => (
  <div role="status">{wrong ? <Notice kind="caution" headline={wrong[0]!} lines={wrong.slice(1)} /> : null}</div>
);

function ShareLimit({ limit, biggest, none, children }: { limit: OneNameLimit; biggest: NameShare | null; none: string; children?: ReactNode }) {
  const [kept, setKept] = useState(limit);
  const save = useCallback(async (pct: number) => {
    const problem = await saveShareLimit(pct);
    if (!problem) setKept({ pct, own: true });
    return problem;
  }, []);
  const { pressed, wrong, choose } = useChoice(save);
  const now: OneNameLimit = pressed === null ? kept : { pct: pressed, own: true };
  const name = now.own ? 'Your limit' : "Lyra's limit";
  return (
    <section aria-label="Most in one share" className={CARD}>
      <HeadlineFigure label="Most in one share" value={sizePct(now.pct)} note={now.own ? 'Lyra flags a holding that grows past this' : "This is Lyra's own, until you choose yours"} />
      {biggest ? (
        <>
          <RangeBar
            bare
            head={{ name: `${displaySymbol(biggest.symbol)} today`, figure: sizePct(biggest.pct) }}
            fills={[{ name: displaySymbol(biggest.symbol), share: biggest.pct / 100, tone: overLimit(biggest.pct, now.pct) ? 'accent' : 'quiet' }]}
            mark={{ at: now.pct / 100 }}
            label={`${displaySymbol(biggest.symbol)}, your largest holding, is ${sizePct(biggest.pct)} of what you hold, against ${now.own ? 'your' : "Lyra's"} limit of ${sizePct(now.pct)}.`}
          />
          <RangeKey mark={name} />
        </>
      ) : <p className="text-sub text-ink-2">{none}</p>}
      <Segmented label="Most in one share" value={now.own ? String(now.pct) : ''} options={optionsOf(SHARES)} onChange={(pct) => choose(Number(pct))} />
      <NotSaved wrong={wrong} />
      {children}
    </section>
  );
}

type Deepest = { state: 'reading' | 'unread' | 'none' } | { state: 'read'; since: string; pct: number };

/** The deepest fall of everything they hold since `since`, or since they first held it when that is later. */
function useDeepest(holdings: PortfolioHolding[], currency: string, since: string | null): { deepest: Deepest; again: () => void } {
  const key = holdingsKey(holdings);
  const [turn, setTurn] = useState(0);
  const [deepest, setDeepest] = useState<Deepest>({ state: key ? 'reading' : 'none' });
  // The page is drawn again after a save with the same holdings in a new list: that is not a reason to read again.
  const held = useRef(holdings);
  held.current = holdings;
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    Promise.all([requestHoldingCloses(key, '5y'), requestPortfolioFrame()]).then(([closes, market]) => {
      if (!live) return;
      const some = closes && Object.values(closes).some((series) => (series?.closes.length ?? 0) > 0);
      if (!closes || !some) return setDeepest({ state: 'unread' });
      const fall = holdingsFall(held.current, closes, market?.audPerUsd ?? null, currency)?.fall ?? null;
      if (!fall) return setDeepest({ state: 'none' });
      const first = fall.days[0]!;
      const start = since && since > first ? since : first;
      setDeepest({ state: 'read', since: dayOf(start, fall.days[fall.days.length - 1]!), pct: Math.abs(deepestSince(fall, start)?.pct ?? 0) });
    });
    return () => {
      live = false;
    };
  }, [key, currency, since, turn]);
  return {
    deepest,
    again: () => {
      setDeepest({ state: 'reading' });
      setTurn((last) => last + 1);
    },
  };
}

function FallLimit({ holdings, currency, since }: { holdings: PortfolioHolding[]; currency: string; since: string | null }) {
  const { limit, save } = useFallLimit(true);
  const { pressed, wrong, choose } = useChoice(save);
  const { deepest, again } = useDeepest(holdings, currency, since);
  const title = 'Deepest fall you would sit through';
  if (limit?.state === 'unread' || limit?.state === 'nowhere') {
    return (
      <section aria-label={title} className={CARD}>
        <HeadlineFigure label={title} value="Not known" />
        <Notice kind="caution" headline={limit.state === 'unread' ? 'Your limit could not be read just now.' : 'This limit cannot be saved yet.'} lines={limit.state === 'unread' ? ['It has not changed.', 'Open this page again in a minute.'] : []} />
      </section>
    );
  }
  const pct = pressed ?? (limit?.state === 'set' ? limit.pct : null);
  const words = deepest.state === 'read' ? (deepest.pct > 0 ? sizePct(deepest.pct) : 'No fall') : '';
  return (
    <section aria-label={title} aria-busy={!limit || undefined} className={CARD}>
      {limit
        ? <HeadlineFigure label={title} value={pct === null ? 'Not set' : sizePct(pct)} note={pct === null ? 'Choose one and Lyra flags a fall past it' : 'Lyra flags a fall past this'} />
        : <span aria-hidden className={`block h-[72px] w-3/5 ${SKELETON}`} />}
      {deepest.state === 'read' ? (
        <>
          <RangeBar
            bare
            head={{ name: `Deepest since ${deepest.since}`, figure: words }}
            fills={[{ name: 'Deepest fall', share: pct === null ? deepest.pct / 100 : alongBar(deepest.pct, pct), tone: pct !== null && overLimit(deepest.pct, pct) ? 'accent' : 'quiet' }]}
            mark={pct === null ? null : { at: LIMIT_AT, known: true }}
            label={`Deepest fall since ${deepest.since}: ${words}${pct === null ? '' : `, against your limit of ${sizePct(pct)}`}.`}
          />
          {pct === null ? null : <RangeKey mark="Your limit" />}
        </>
      ) : deepest.state === 'reading' ? (
        <div role="status" className="grid gap-[8px]">
          <span className="text-sub text-ink-2">Reading past prices</span>
          <span aria-hidden className={`block h-[8px] ${SKELETON}`} />
        </div>
      ) : deepest.state === 'unread' ? (
        <p className="flex flex-wrap items-center justify-between gap-x-[12px] text-sub text-ink-2">Past prices could not be read just now. <TextAction label="Try again" onClick={again} /></p>
      ) : <p className="text-sub text-ink-2">{holdings.length > 0 ? 'No prices yet since you bought.' : 'You hold no shares yet.'}</p>}
      {/* Not before the saved limit is read: an answer that came after a press would draw the old figure over the new one. */}
      {limit
        ? <Segmented label={title} value={pct === null ? '' : String(pct)} options={optionsOf(FALLS)} onChange={(next) => choose(Number(next))} />
        : <span aria-hidden className={`block h-[calc(2.75rem+8px)] ${SKELETON}`} />}
      <NotSaved wrong={wrong} />
    </section>
  );
}

export function YourLimits({ share, shareUnread = false, biggest, none, holdings, currency, since }: {
  share: OneNameLimit;
  /** Their limit could not be read: Lyra's own is then never shown as theirs. */
  shareUnread?: boolean;
  biggest: NameShare | null;
  /** What is said where there is no largest holding to draw. */
  none: string;
  holdings: PortfolioHolding[];
  currency: string;
  /** The day their goal started. Null with no goal. */
  since: string | null;
}) {
  return (
    <div data-your-limits className="grid min-w-0 gap-[16px] lg:grid-cols-2 lg:items-start">
      {shareUnread ? (
        <section aria-label="Most in one share" className={CARD}>
          <HeadlineFigure label="Most in one share" value="Not known" />
          <Notice kind="caution" headline="Your limit could not be read just now." lines={['It has not changed.', 'Open this page again in a minute.']} />
        </section>
      ) : <ShareLimit limit={share} biggest={biggest} none={none} />}
      <FallLimit holdings={holdings} currency={currency} since={since} />
    </div>
  );
}
