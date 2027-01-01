'use client';

/**
 * How confident the reader is in one holding today, as holding-confidence-v3.html draws it: a number from 1 to 5 and a
 * reason in a line, then the facts Lyra holds for and against the company, then their past answers on the price line,
 * each beside what the price did next. It opens over Portfolio at the same address, as one name's fall does. The facts
 * are matched to the reason in this browser, no AI is asked, and nothing here says to buy or sell.
 */
import { ArrowUpRight, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LogoTile } from '@/components/LogoTile';
import { SKELETON } from '@/components/phone/Figure';
import { Sentences } from '@/components/Sentences';
import { useCheckIns } from '@/components/portfolio/useCheckIns';
import { PretendTradeSheet } from '@/components/practice/PretendTradeSheet';
import { Action, HeadlineFigure, ICON, kitLabelClass, ListCard, Notice, PlainRow, SourceLine, TextAction } from '@/components/ScreenKit';
import { PinShape } from '@/components/ScreenKitCharts';
import { SpanSwitch, TextField } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { AFTER_DAYS, checkInDay, closesFor, LEVELS, levelWords, pastView, REASON_MAX, savedWords, type CheckIn, type DailyLine, type Level } from '@/lib/check-ins';
import { evidenceOn, notCheckedWords, type EvidenceFact, type EvidenceRead, type EvidenceSide } from '@/lib/holding-evidence';
import { howItWorks } from '@/lib/how-it-works-links';
import { dayInWords, localDayIso } from '@/lib/local-day';
import { markSourceWords, sessionsBehind } from '@/lib/mark-price';
import { requestEvidence } from '@/lib/request-evidence';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { clockIn } from '@/lib/timezone';

const ASK = 'check-in:';
const PAST = 'check-ins:';
/** The history entry's name for a holding's check-in, and for its past ones on a phone, beside the holdings' own keys. */
export const checkInKey = (holdingKey: string) => `${ASK}${holdingKey}`;
const pastKey = (holdingKey: string) => `${PAST}${holdingKey}`;

export type CheckInView = 'ask' | 'past';
export function checkInOf(key: string | null): { holdingKey: string; view: CheckInView } | null {
  if (key?.startsWith(ASK)) return { holdingKey: key.slice(ASK.length), view: 'ask' };
  if (key?.startsWith(PAST)) return { holdingKey: key.slice(PAST.length), view: 'past' };
  return null;
}

/** From this width the evidence and the past check-ins sit side by side, as the drawing's laptop frame has them. */
const BESIDE = '(min-width: 1280px)';
const watchBeside = (changed: () => void) => {
  const query = window.matchMedia?.(BESIDE);
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
};
const useBeside = () => useSyncExternalStore(watchBeside, () => Boolean(window.matchMedia?.(BESIDE).matches), () => false);

const CARD = 'terminal-panel min-w-0 rounded-panel px-[16px]';
const TITLE = 'pt-[12px] text-body font-[650] text-ink';
/** Past check-ins shown before "Show all", as the drawing has them. */
const ROWS = 3;

const Dot = ({ className }: { className: string }) => <span aria-hidden className={`h-[10px] w-[10px] shrink-0 rounded-full ${className}`} />;

/** The way in, on an opened holding. `card` gives it a card of its own, on the phone's page. */
export function CheckInRow({ symbol, holdingKey, card = false, onOpen }: { symbol: string; holdingKey: string; card?: boolean; onOpen: (key: string) => void }) {
  const key = checkInKey(holdingKey);
  return (
    <div data-check-in-row={symbol} className={`relative flex min-h-[52px] items-center gap-[12px] ${card ? 'terminal-panel rounded-card px-[16px]' : ''}`}>
      <div className="min-w-0 flex-1 py-[8px]">
        <p className="text-body font-semibold text-ink">How confident are you today?</p>
        <p className="text-xs text-ink-3">A number and a reason, then the evidence</p>
      </div>
      <ChevronRight aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      <button
        type="button"
        data-open-holding={key}
        onClick={() => onOpen(key)}
        className="absolute inset-0 rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-focus"
      >
        <span className="sr-only">How confident are you in {symbol} today?</span>
      </button>
    </div>
  );
}

function Skeleton({ shapes, says }: { shapes: string[]; says: string }) {
  return (
    <section aria-busy aria-label={says} className={`${CARD} grid gap-[12px] py-[16px]`}>
      {shapes.map((shape, place) => <span key={`${shape}-${place}`} aria-hidden data-skeleton className={`block ${shape} ${SKELETON}`} />)}
      <span className="sr-only">{says}</span>
    </section>
  );
}

type Given = { level: Level; reason: string };

/** The question. `first` fills it with today's answer when that is being changed. `onGive` answers false when it did not save. */
function AskCard({ symbol, first, nowhere, onGive, onCancel }: {
  symbol: string;
  first: Given | null;
  /** There is nowhere to keep an answer yet, so the button does not say "Save". */
  nowhere: boolean;
  onGive: (given: Given) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [level, setLevel] = useState<Level | null>(first?.level ?? null);
  const [reason, setReason] = useState(first?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<'level' | 'save' | null>(null);
  async function give(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (level === null) {
      setWrong('level');
      return;
    }
    setBusy(true);
    const kept = await onGive({ level, reason: reason.trim() });
    setBusy(false);
    setWrong(kept ? null : 'save');
  }
  return (
    <>
      {wrong === 'save' ? <Notice kind="trouble" headline="That did not save" lines={['Nothing changed.', 'Your answer is still here.']} /> : null}
      {nowhere ? <Notice headline="Check-ins cannot be saved yet" lines={['You can still see the evidence.']} /> : null}
      <form noValidate onSubmit={give} className={`${CARD} pb-[16px]`} aria-label={`How confident are you in ${symbol} today?`}>
        <h2 className={TITLE}>How confident are you in {symbol} today?</h2>
        <p className="mt-[4px] text-sub text-ink-2">
          <Sentences plain headline={nowhere || wrong === 'save' ? 'Ten seconds.' : 'Saved for today only.'} lines={nowhere || wrong === 'save' ? [] : ['Ten seconds.']} />
        </p>
        <div className="mt-[12px]">
          <SpanSwitch<string>
            label="How confident, from 1, very low, to 5, very high"
            value={level === null ? '' : String(level)}
            onChange={(picked) => {
              setLevel(LEVELS.find((one) => String(one) === picked) ?? null);
              setWrong((before) => (before === 'level' ? null : before));
            }}
            options={LEVELS.map((one) => ({ value: String(one), label: String(one) }))}
          />
        </div>
        <p className="mt-[4px] text-small text-ink-3">1 is very low, 5 is very high</p>
        {wrong === 'level' ? <p role="alert" className="mt-[4px] text-small text-negative-soft">Pick a number from 1 to 5 first.</p> : null}
        <div className="mt-[12px] grid gap-[12px]">
          <TextField label="Why, in a line" value={reason} onChange={setReason} placeholder="e.g. data centre demand" input={{ name: 'reason', autoComplete: 'off', maxLength: REASON_MAX, enterKeyHint: 'done' }} />
          <Action wide type="submit" disabled={busy}>{busy ? 'Saving' : wrong === 'save' ? 'Try again' : nowhere ? 'See the evidence' : 'Save and see the evidence'}</Action>
          {onCancel ? <Action quiet wide onClick={onCancel}>Keep it as it was</Action> : null}
        </div>
      </form>
    </>
  );
}

function FactRow({ side, fact, source, href }: EvidenceFact) {
  const inside = (
    <>
      <Dot className={side === 'for' ? 'bg-positive' : 'bg-accent'} />
      <span className="min-w-0 flex-1">
        <b className="block break-words text-body font-semibold leading-[1.3] text-ink">{fact}</b>
        <span className="mt-[2px] block break-words text-small text-ink-3">{source}</span>
      </span>
      {href ? <ArrowUpRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" /> : null}
    </>
  );
  const look = 'flex min-h-[52px] items-center gap-[12px] py-[8px]';
  return (
    <li data-evidence={side} className="border-b border-line last:border-b-0">
      {href ? <a href={href} target="_blank" rel="noopener noreferrer" className={`${look} transition hover:bg-panel`}>{inside}</a> : <div className={look}>{inside}</div>}
    </li>
  );
}

function Side({ label, side }: { label: string; side: EvidenceSide }) {
  return (
    <div className="pt-[12px]">
      <h3 className={kitLabelClass}>{label}</h3>
      {side.note ? <p className="mt-[4px] text-sub text-ink-2"><Sentences plain headline={side.note} /></p> : null}
      {side.facts.length ? <ul aria-label={label}>{side.facts.map((fact) => <FactRow key={fact.id} {...fact} />)}</ul> : null}
    </div>
  );
}

/** Both sides, always: what points against the company is never left out because the reader is confident. */
function EvidenceCard({ symbol, reason, read }: { symbol: string; reason: string; read: EvidenceRead }) {
  const evidence = evidenceOn(reason, read);
  const title = evidence.onReason ? 'Evidence on your reason' : `What Lyra has on ${symbol}`;
  return (
    <section className={`${CARD} pb-[12px]`} aria-label={title}>
      <h2 className={TITLE}>{title}</h2>
      <p className="mt-[4px] text-sub text-ink-2"><Sentences plain headline={evidence.about} /></p>
      <Side label={`For ${symbol}`} side={evidence.for} />
      <Side label={`Against ${symbol}`} side={evidence.against} />
      <p className="mt-[8px] text-small leading-[1.4] text-ink-3">
        <Sentences plain headline={notCheckedWords(read)} lines={['Company figures are for the whole company.', `Looked up ${clockIn(new Date(read.at))}.`]} />
      </p>
    </section>
  );
}

function useCloses(symbol: string, range: '1y' | '5y'): { line: DailyLine | null | undefined; source: string | null; again: () => void } {
  const [read, setRead] = useState<{ of: string; line: DailyLine | null } | null>(null);
  const [turn, setTurn] = useState(0);
  const of = `${symbol}:${range}`;
  useEffect(() => {
    let live = true;
    requestHoldingCloses(symbol, range).then((closes) => {
      const series = closes?.[symbol];
      if (live) setRead({ of, line: series?.closes.length ? series : null });
    });
    return () => {
      live = false;
    };
  }, [symbol, range, of, turn]);
  const line = read?.of === of ? read.line : undefined;
  const priceDay = line?.dates.at(-1);
  return {
    line,
    source: line && priceDay ? markSourceWords(sessionsBehind([{ symbol, priceDay, priceFinal: line.lastDayFinished !== false }])) : null,
    // A read that failed is not kept by the request, so asking again is a new read.
    again: () => {
      setRead(null);
      setTurn((last) => last + 1);
    },
  };
}

/** Past answers on the price line, each with what the price did over the next 20 trading days: a figure, never a verdict. */
function PastCard({ symbol, mine, today }: { symbol: string; mine: CheckIn[]; today: string }) {
  const { line, source, again } = useCloses(symbol, closesFor(mine, today));
  const [all, setAll] = useState(false);
  const view = pastView(mine, line ?? null, today);
  const { chart } = view;
  const marks = chart ? priceMarks(Math.min(...chart.closes), Math.max(...chart.closes)) : [];
  const shown = all ? view.rows : view.rows.slice(0, ROWS);
  return (
    <section className={`${CARD} pb-[12px] pt-[16px]`} aria-label={`Your check-ins on ${symbol}`}>
      <h2><HeadlineFigure label={`Your check-ins on ${symbol}`} value={view.count} sub={view.sub} /></h2>
      <div className="mt-[16px]">
        {line === undefined ? (
          <div aria-busy>
            <span aria-hidden data-skeleton className={`block h-[224px] w-full ${SKELETON}`} />
            <span className="sr-only">Reading the price</span>
          </div>
        ) : chart ? (
          <PriceChart
            points={chart.closes}
            marks={marks}
            markWords={(mark) => markWords(mark, marks)}
            // The round mark, as drawn. A diamond is a results day on every other chart.
            pins={chart.pins.map((at) => ({ at, kind: 'dividend' as const }))}
            days={chart.feet}
            label={`The price of ${symbol} from ${checkInDay(chart.days[0]!, today)} to ${checkInDay(chart.to, today)}, with your check-ins marked on it.`}
          />
        ) : (
          <div className="grid gap-[12px]">
            <Notice kind="trouble" headline="The price could not be read" lines={['Your check-ins are kept.', 'What the price did next is not shown.']} />
            <Action quiet wide onClick={again}>Try again</Action>
          </div>
        )}
      </div>
      {chart ? (
        <ul aria-label="What the chart shows" className="mt-[8px] flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
          <li className="inline-flex min-h-[24px] items-center gap-[6px]"><Dot className={chart.up ? 'bg-positive' : 'bg-negative'} /><b className="font-semibold text-ink">{symbol}</b></li>
          <li className="inline-flex min-h-[24px] items-center gap-[6px]"><PinShape kind="dividend" />A check-in</li>
        </ul>
      ) : null}
      <ul aria-label={`Each check-in on ${symbol}`} className="mt-[4px]">
        {shown.map((row) => (
          <PlainRow
            key={row.day}
            name={row.name}
            second={row.reason}
            lead={<Dot className="bg-blue" />}
            tall
            strong
            value={line === undefined ? undefined : row.value}
            valueNote={row.note}
            valueNoteTone={row.tone}
          />
        ))}
      </ul>
      {view.rows.length > ROWS && !all ? <TextAction label={`Show all ${view.rows.length}`} onClick={() => setAll(true)} /> : null}
      <p className="mt-[8px] text-small leading-[1.4] text-ink-3">
        <Sentences plain headline="Past results do not predict the next one." lines={[`The ${AFTER_DAYS} days are trading days.`, ...(source ? [`${source}.`] : [])]} />
      </p>
    </section>
  );
}

/** A pretend trade on the same company: its own sheet asks how much, and nothing is bought before that. */
function PretendCard({ symbol, quiet }: { symbol: string; quiet: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListCard label="Test this view with pretend money" actions={<Action wide quiet={quiet} onClick={() => setOpen(true)}>Test with pretend money</Action>}>
        <PlainRow name="Test this view with pretend money" second="A practice trade, checked on days 5, 20 and 60" lead={<Dot className="bg-blue" />} tall />
      </ListCard>
      {/* Drawn at the page root: a frosted card would otherwise hold the fixed sheet inside itself. */}
      {open ? createPortal(<PretendTradeSheet symbol={symbol} cameFrom="own_idea" onClose={() => setOpen(false)} />, document.body) : null}
    </>
  );
}

function NonePast({ symbol }: { symbol: string }) {
  return (
    <section className={`${CARD} grid gap-[4px] py-[16px]`} aria-label="Your check-ins">
      <p className="text-body font-semibold text-ink">No check-ins on {symbol} yet</p>
      <p className="text-small text-ink-3">Answer once and Lyra looks up your reason, for and against.</p>
    </section>
  );
}

export function HoldingCheckInPage({ symbol, company, group, bell, account, view, holdingKey, backLabel, onBack, onOpen }: {
  symbol: string;
  company?: string;
  group?: string;
  bell?: ReactNode;
  /** Kept in the reader's account. Without one they stay in this browser. */
  account: boolean;
  view: CheckInView;
  holdingKey: string;
  backLabel: string;
  /** One step back: the ask from the past check-ins on a phone, and Portfolio from the ask. */
  onBack: () => void;
  onOpen: (key: string) => void;
}) {
  const { checkIns, save, readAgain } = useCheckIns(account);
  const beside = useBeside();
  const heading = useRef<HTMLHeadingElement>(null);
  const answered = useRef<HTMLDivElement>(null);
  /** An answer just given that the list does not hold: the list could not be read, or there is nowhere to keep it. */
  const [given, setGiven] = useState<{ checkIn: CheckIn; kept: boolean } | null>(null);
  const [changing, setChanging] = useState(false);
  const [turn, setTurn] = useState(0);
  const [found, setFound] = useState<{ read: EvidenceRead | null; at: Date } | null>(null);

  // Each view starts at its top, with a screen reader on its name.
  useEffect(() => {
    document.documentElement.scrollTo?.({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
  }, [view]);

  const today = localDayIso(new Date());
  const mine = checkIns?.state === 'read' ? checkIns.all.filter((checkIn) => checkIn.symbol === symbol) : [];
  const listed = mine.find((checkIn) => checkIn.day === today);
  const answer = listed ? { checkIn: listed, kept: true } : given?.checkIn.day === today ? given : null;
  const asking = !answer || changing;
  const nowhere = checkIns?.state === 'nowhere';

  const wantsEvidence = answer !== null;
  useEffect(() => {
    if (!wantsEvidence) return undefined;
    let live = true;
    requestEvidence(symbol).then((read) => {
      if (live) setFound({ read, at: new Date() });
    });
    return () => {
      live = false;
    };
  }, [symbol, wantsEvidence, turn]);
  const lookAgain = useCallback(() => {
    setFound(null);
    setTurn((last) => last + 1);
  }, []);

  async function give({ level, reason }: Given): Promise<boolean> {
    const saved = await save(symbol, level, reason);
    if (saved.state === 'failed') return false;
    setGiven(saved.state === 'saved' ? { checkIn: saved.checkIn, kept: true } : { checkIn: { symbol, day: today, level, reason }, kept: false });
    setChanging(false);
    document.documentElement.scrollTo?.({ top: 0, behavior: 'instant' });
    // The button that was pressed is gone, so the keyboard goes to what it did.
    window.requestAnimationFrame(() => answered.current?.focus({ preventScroll: true }));
    return true;
  }

  const past = view === 'past';
  const count = mine.length;
  const oldest = mine[count - 1]?.day;
  const under = past ? [symbol, oldest ? `since ${checkInDay(oldest, today)}` : null] : [company ? symbol : null, group];

  const answerCards = answer && !asking ? (
    <>
      <div ref={answered} tabIndex={-1} className="grid gap-[4px] outline-none" data-check-in-answer>
        {found && !found.read ? (
          <Notice
            kind="caution"
            headline={answer.kept ? 'Saved, but the evidence could not be read' : 'The evidence could not be read'}
            lines={[...(answer.kept ? [`Your ${levelWords(answer.checkIn.level)} is kept for ${dayInWords(answer.checkIn.day)}.`] : []), `Tried ${clockIn(found.at)}.`]}
          />
        ) : (
          <Notice
            icon={Check}
            headline={answer.kept ? savedWords(answer.checkIn) : `Not saved: ${levelWords(answer.checkIn.level)}`}
            lines={answer.checkIn.reason ? [`Your reason: ${answer.checkIn.reason}`] : undefined}
          />
        )}
        <div><TextAction label="Change it" ariaLabel="Change today's answer" onClick={() => setChanging(true)} /></div>
      </div>
      {found && !found.read ? <Action wide onClick={lookAgain}>Look it up again</Action>
        : found?.read ? <EvidenceCard symbol={symbol} reason={answer.checkIn.reason} read={found.read} />
        : <Skeleton says="Looking up the evidence" shapes={['h-[18px] w-2/3', 'h-[12px] w-1/4', 'h-[44px] w-full', 'h-[44px] w-full', 'h-[12px] w-1/4', 'h-[44px] w-full', 'h-[44px] w-full']} />}
    </>
  ) : null;

  const left = !checkIns ? (
    <>
      <Skeleton says="Reading your check-ins" shapes={['h-[18px] w-4/5', 'h-[12px] w-1/2', 'h-[40px] w-full', 'h-[44px] w-full', 'h-[44px] w-full']} />
      {beside ? null : <Skeleton says="Reading your past check-ins" shapes={['h-[16px] w-2/3', 'h-[44px] w-full']} />}
    </>
  ) : (
    <>
      {asking ? <AskCard symbol={symbol} first={answer?.checkIn ?? null} nowhere={nowhere} onGive={give} onCancel={answer ? () => setChanging(false) : undefined} /> : answerCards}
      {beside || nowhere ? null : checkIns.state === 'unread' ? <Unread onAgain={readAgain} /> : count ? (
        <ListCard label="See your past check-ins" actions={<Action quiet wide onClick={() => onOpen(pastKey(holdingKey))}>Open your check-ins</Action>}>
          <PlainRow name="See your past check-ins" second={`${count} so far, each against what the price did next`} lead={<Dot className="bg-blue" />} tall />
        </ListCard>
      ) : <NonePast symbol={symbol} />}
    </>
  );
  const right = !checkIns ? <Skeleton says="Reading your past check-ins" shapes={['h-[12px] w-1/3', 'h-[34px] w-1/2', 'h-[224px] w-full', 'h-[44px] w-full', 'h-[44px] w-full']} />
    : checkIns.state === 'unread' ? <Unread onAgain={readAgain} />
    : (
      <>
        {nowhere ? null : count ? <PastCard symbol={symbol} mine={mine} today={today} /> : <NonePast symbol={symbol} />}
        {/* One main button a screen: beside the question, that is the question's own. */}
        <PretendCard symbol={symbol} quiet={beside && (asking || (found !== null && !found.read))} />
      </>
    );

  return (
    <div className="mx-auto grid max-w-3xl min-w-0 gap-[12px] pb-28 xl:max-w-none xl:pb-6" data-check-in-page={symbol}>
      <div className="flex min-w-0 items-center gap-[8px]">
        <button type="button" onClick={onBack} aria-label={backLabel} className="-ml-[12px] grid h-11 w-11 shrink-0 place-items-center text-ink-2">
          <ChevronLeft aria-hidden size={ICON.body} strokeWidth={ICON.stroke} />
        </button>
        {past ? null : <LogoTile symbol={symbol} name={company} size="tile" />}
        <div className="min-w-0 flex-1">
          <h1 ref={heading} tabIndex={-1} className="break-words text-title font-bold leading-tight text-ink outline-none">{past ? 'Your check-ins' : company ?? symbol}</h1>
          <p className="break-words text-sub text-ink-2">{under.filter(Boolean).join(' · ')}</p>
        </div>
        {bell && !past ? <span className="-my-[4px] -mr-[12px] flex">{bell}</span> : null}
      </div>
      <div className="grid min-w-0 items-start gap-[12px] xl:grid-cols-2 xl:gap-[16px]">
        {beside || !past ? <div className="grid min-w-0 gap-[12px]">{left}</div> : null}
        {beside || past ? <div className="grid min-w-0 gap-[12px]">{right}</div> : null}
      </div>
      <SourceLine
        lines={[{ text: account ? 'Your check-ins are private to you' : 'Your check-ins stay in this browser' }, { text: 'Lyra never says buy or sell' }]}
        href={howItWorks('watchlistPortfolio')}
      />
    </div>
  );
}

function Unread({ onAgain }: { onAgain: () => void }) {
  return (
    <section className="grid gap-[12px]" aria-label="Your past check-ins">
      <Notice kind="trouble" headline="Your past check-ins could not be read" lines={['They are not gone.', 'You can still answer for today.']} />
      <Action quiet wide onClick={onAgain}>Try again</Action>
    </section>
  );
}
