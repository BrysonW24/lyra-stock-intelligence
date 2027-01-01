'use client';

/**
 * The history of a holding (holding-history-v3.html): every purchase an account saved and each change to one, from the
 * record the database keeps. One holding's opens over Portfolio's own list at any width, as its what-if does; every
 * holding's is the page All changes. It says what changed and never why, and nothing here can change a row.
 * The words and the sums are in `@/lib/holding-history`.
 */
import { ArrowRight, ChevronRight, History } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { LogoTile } from '@/components/LogoTile';
import { useLaptop } from '@/components/onboarding/SetupScreen';
import { SKELETON } from '@/components/phone/Figure';
import { HoldingHistoryChart } from '@/components/portfolio/HoldingHistoryChart';
import { Action, CompareTable, EmptyState, HeadlineFigure, ICON, IconTile, ListCard, Notice, PlainRow, Tag, kitLabelClass } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { formatShares } from '@/lib/format';
import {
  KEPT_FROM, entriesCount, entryWords, fieldsOf, kindWord, savedDay, savedWhen, shortDay, sinceWords, symbolHistory, symbolOf,
  type ChangeKind, type HoldingChange,
} from '@/lib/holding-history';
import { readHistory, type HistoryRead } from '@/lib/holding-history-client';
import { localDayIso, noYear, writtenDay } from '@/lib/local-day';
import type { PortfolioHolding } from '@/types/scanner';

const HISTORY = 'history:';
/** The history entry's name for one holding's history, and for one change in it. By ticker, as a company's purchases are joined. */
export const historyKey = (symbol: string, change?: number) => `${HISTORY}${symbol}${change === undefined ? '' : `#${change}`}`;
export function historyOf(key: string | null): { symbol: string; change: number | null } | null {
  if (!key?.startsWith(HISTORY)) return null;
  const [symbol, change] = key.slice(HISTORY.length).split('#') as [string, string?];
  return { symbol, change: change ? Number(change) : null };
}

const PRESS = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-focus';
const todayNow = () => localDayIso(new Date());

/** The account's history, and a way to ask for it again. With no account there is nothing to ask for. */
export function useHistoryRead(account: boolean): { read: HistoryRead; again: () => void } {
  const [read, setRead] = useState<HistoryRead>(account ? { state: 'loading' } : { state: 'device' });
  const here = useRef(true);
  const ask = useCallback(() => {
    if (!account) return setRead({ state: 'device' });
    setRead({ state: 'loading' });
    void readHistory().then((next) => here.current && setRead(next));
  }, [account]);
  useEffect(() => {
    here.current = true;
    ask();
    return () => {
      here.current = false;
    };
  }, [ask]);
  return { read, again: ask };
}

/** The way in: one row among an opened holding's own, after Trades. Read again when the holding's figures change. */
export function HoldingHistoryRow({ holding, account, onOpen }: { holding: PortfolioHolding; account: boolean; onOpen: (key: string) => void }) {
  const { symbol } = holding;
  const [read, setRead] = useState<HistoryRead>({ state: 'loading' });
  const figures = [holding.quantity, holding.averagePrice, holding.brokerageFee, holding.purchaseDate].join('|');
  useEffect(() => {
    if (!account) return;
    let here = true;
    void readHistory().then((next) => here && setRead(next));
    return () => {
      here = false;
    };
  }, [account, symbol, figures]);
  const kept = account && read.state === 'ready' ? symbolHistory(read, symbol, todayNow()) : null;
  const last = kept?.entries[0];
  const second = !account || read.state === 'device' ? 'Needs an account'
    : read.state === 'loading' ? 'Reading your history'
      : read.state === 'failed' ? 'Your history did not load'
        : read.state === 'signed-out' ? 'Sign in to see it'
          : last ? `Last one ${shortDay(savedDay(last), todayNow())}` : (kept && sinceWords(kept)) ?? 'No changes kept yet';
  const key = historyKey(symbol);
  return (
    <li data-holding-history-row={symbol} className="border-b border-line last:border-b-0">
      <button type="button" aria-label={[`History of ${symbol}`, second, last && kept ? entriesCount(kept.entries.length) : null].filter(Boolean).join(', ')} data-open-holding={key} onClick={() => onOpen(key)} className={`flex min-h-[52px] w-full items-center gap-[12px] py-1.5 text-left ${PRESS}`}>
        <IconTile icon={History} row />
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-ink">History<span className="sr-only"> of {symbol}</span></span>
          <span className="block text-xs text-ink-3">{second}</span>
        </span>
        {last && kept ? <span className="shrink-0 text-sub tabular-nums text-ink-2">{entriesCount(kept.entries.length)}</span> : null}
        <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </button>
    </li>
  );
}

/** Portfolio's way to every holding's entries. */
export function AllChangesRow() {
  return <PlainRow name="All changes" second="Every entry you saved, newest first" icon={History} chevron href="/portfolio/history" />;
}

/** One entry in a list, the whole row a button. `named` starts it with the company, for the list of every holding. */
export function EntryRow({ change, named = false, picked = false, way, onPress }: { change: HoldingChange; named?: boolean; picked?: boolean; way: string; onPress: () => void }) {
  const symbol = symbolOf(change);
  const day = savedDay(change);
  return (
    <li data-entry={change.id} data-picked={picked || undefined} className={`-mx-4 border-b border-line px-[16px] last:border-b-0 ${picked ? 'bg-blue-tint' : ''}`}>
      <button type="button" data-open-holding={way} aria-current={picked || undefined} onClick={onPress} className={`flex min-h-[60px] w-full items-center gap-[12px] py-[8px] text-left ${PRESS}`}>
        {named ? <LogoTile symbol={symbol} /> : null}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-body font-semibold text-ink">{named ? symbol : entryWords(change)}</span>
          {named ? <span className="block break-words text-xs text-ink-3">{entryWords(change)}</span> : null}
          <span className="block text-xs text-ink-3">{named ? noYear(day) : writtenDay(day)}</span>
        </span>
        <span className="shrink-0 whitespace-nowrap"><Tag kind={change.kind === 'added' ? 'info' : 'plain'}>{kindWord(change)}</Tag></span>
        <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </button>
    </li>
  );
}

const TITLE: Record<ChangeKind, string> = { added: 'Added', changed: 'A change', closed: 'Closed', reopened: 'Opened again', removed: 'Removed' };
/** Over the figures of an entry with only one side to show, or two that are the same. */
const ONE_SIDE: Record<ChangeKind, string> = { added: 'What you saved', changed: 'What you saved', closed: 'What it was', reopened: 'What it is', removed: 'What it was' };

/** One entry opened: what changed, before and after, then what did not. */
export function ChangeDetail({ change }: { change: HoldingChange }) {
  const fields = fieldsOf(change);
  const changed = fields.filter((field) => field.changed);
  const same = fields.filter((field) => !field.changed);
  const shares = changed.length === 1 && changed[0]!.name === 'Shares' && change.before?.shares != null && change.after?.shares != null ? changed[0]! : null;
  return (
    <div className="grid min-w-0 gap-[12px]" data-change={change.id}>
      {shares ? (
        <section aria-label="Shares, before and after" className="terminal-panel flex min-w-0 flex-wrap items-center gap-[16px] rounded-panel p-4">
          <p className="min-w-0"><span className="block text-small text-ink-3">Before</span><b className="block break-words text-figure font-bold leading-[1.1] tracking-[-0.02em] tabular-nums text-ink-3">{shares.before}</b></p>
          <ArrowRight aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
          <p className="min-w-0"><span className="block text-small text-ink-3">After</span><b className="block break-words text-figure font-bold leading-[1.1] tracking-[-0.02em] tabular-nums text-ink">{shares.after}</b></p>
          <p className="self-end pb-[4px] text-body text-ink">{change.after!.shares === 1 ? 'share' : 'shares'}</p>
        </section>
      ) : changed.length ? (
        <section aria-label="Changed" className="terminal-panel min-w-0 rounded-panel px-4 pb-[8px] pt-[12px]">
          <h2 className="text-body font-[650] text-ink">Changed</h2>
          <CompareTable caption="What changed, before and after" names={['Before', 'After']} rows={changed.map(({ name, before, after }) => ({ measure: name, values: [{ text: before ?? '-' }, { text: after ?? '-' }] }))} />
        </section>
      ) : null}
      {same.length ? (
        <ListCard title={changed.length ? 'Not changed' : ONE_SIDE[change.kind]}>
          {same.map(({ name, before, after }) => <PlainRow key={name} tall name={name} value={(after ?? before)!} />)}
        </ListCard>
      ) : null}
      {change.kind === 'added' ? null : (
        <Notice headline="Lyra keeps what changed, not why." lines={['A sale, a correction and an undo look the same here.']} link={{ label: 'Shares you sold', href: '/portfolio/sold' }} />
      )}
    </div>
  );
}

/** A page's name, which takes the keyboard when what is shown changes, as a page of its own would. */
export function HistoryHead({ shown, ...header }: { shown: string | number; title: string; sub: string; mark?: ReactNode } & ({ onBack: () => void; backHref?: undefined } | { backHref: string; onBack?: undefined })) {
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.documentElement.scrollTo?.({ top: 0, behavior: 'instant' });
    head.current?.focus({ preventScroll: true });
  }, [shown]);
  return <div ref={head} tabIndex={-1} role="group" aria-label={header.title} className="outline-none"><PageHeader {...header} /></div>;
}

/** Everything a history says before it has one to show, the same on one holding's and on every holding's. */
export function HistoryWaits({ read, again }: { read: HistoryRead; again: () => void }) {
  if (read.state === 'loading') {
    return (
      <div className="grid gap-[12px]" aria-busy aria-label="Loading your history" role="status">
        {[['h-[16px] w-2/5', 'h-[38px] w-3/5', 'h-[176px] w-full'], ['h-[44px] w-full', 'h-[44px] w-full', 'h-[44px] w-full']].map((shapes, card) => (
          <div key={card} className="terminal-panel grid gap-[12px] rounded-panel p-4">
            {shapes.map((shape, row) => <span key={row} aria-hidden data-skeleton className={`block ${shape} ${SKELETON}`} />)}
          </div>
        ))}
      </div>
    );
  }
  if (read.state === 'failed') {
    return (
      <>
        <Notice kind="trouble" headline="Your history did not load." lines={['Your holdings are not affected.']} />
        <Action quiet wide onClick={again}>Try again</Action>
      </>
    );
  }
  return (
    <section className="terminal-panel rounded-panel">
      {read.state === 'signed-out' ? <EmptyState line="Sign in to see your history" action={<Action href="/auth/login">Sign in</Action>} />
        : read.state === 'device' ? <EmptyState icon={History} line="History needs an account" second="On this device Lyra keeps only what you hold now." />
          : <EmptyState icon={History} line="No changes kept yet" second="The next time you add or edit a holding, it shows here." />}
    </section>
  );
}

/** A list, and on a laptop the picked entry beside it. */
export function BesideList({ children, change, named = false }: { children: ReactNode; change: HoldingChange | null; named?: boolean }) {
  return (
    <div className={`grid min-w-0 gap-[12px] ${change ? 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start' : ''}`}>
      <div className="grid min-w-0 gap-[12px]">{children}</div>
      {change ? (
        <div className="grid min-w-0 gap-[12px]" data-beside>
          <h2 aria-live="polite" className={kitLabelClass}>{named ? `${symbolOf(change)} · ` : ''}{kindWord(change)} {savedWhen(change)}</h2>
          <ChangeDetail change={change} />
        </div>
      ) : null}
    </div>
  );
}

/** The layout of both history pages: one narrow column, and room for two on a laptop. */
export const HISTORY_PAGE = 'mx-auto grid max-w-3xl min-w-0 gap-[12px] pb-28 xl:max-w-[1160px] xl:pb-6';

export function HoldingHistoryPage({ symbol, company, change: asked, account, onBack, onOpen }: {
  symbol: string;
  company?: string;
  /** The change opened, on a screen with no room to show it beside the list. */
  change: number | null;
  account: boolean;
  onBack: () => void;
  onOpen: (key: string) => void;
}) {
  const { read, again } = useHistoryRead(account);
  const laptop = useLaptop();
  const [picked, setPicked] = useState<number | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const today = todayNow();
  const kept = read.state === 'ready' ? symbolHistory(read, symbol, today) : null;
  const find = (id: number | null) => kept?.entries.find((entry) => entry.id === id) ?? null;
  const opened = laptop ? null : find(asked);
  const beside = laptop ? find(picked) ?? find(asked) ?? kept?.entries[0] ?? null : null;
  // Back from a change: the keyboard is on the row that opened it, not at the top of the list again.
  const last = useRef<number | null>(null);
  const openedId = opened?.id ?? null;
  useEffect(() => {
    const before = last.current;
    last.current = openedId;
    if (before === null || openedId !== null) return;
    const row = page.current?.querySelector<HTMLElement>(`[data-entry="${before}"] button`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'center' });
  }, [openedId]);
  const mark = <LogoTile symbol={symbol} name={company} />;
  return (
    <div ref={page} className={HISTORY_PAGE} data-holding-history={symbol} data-follows-text>
      <HistoryHead
        shown={openedId ?? symbol}
        title={opened ? TITLE[opened.kind] : 'History'}
        sub={opened ? `${symbol} · ${savedWhen(opened)}` : `${symbol} · every entry you saved`}
        mark={mark}
        onBack={onBack}
      />
      {opened ? <ChangeDetail change={opened} /> : !kept?.since ? <HistoryWaits read={read} again={again} /> : (
        <BesideList change={beside}>
          <section aria-label="You hold now" className="terminal-panel grid min-w-0 gap-[12px] rounded-panel p-4">
            <HeadlineFigure label="You hold now" value={kept.now === null ? 'Not known' : `${formatShares(kept.now)} ${kept.now === 1 ? 'share' : 'shares'}`} note={sinceWords(kept)} />
            {kept.line ? (
              <div className="grid gap-[12px]">
                <h2 className="text-sub text-ink-2">Shares, by the day you saved them</h2>
                <HoldingHistoryChart line={kept.line} today={today} />
              </div>
            ) : null}
          </section>
          {kept.entries.length ? (
            <ListCard title="Every entry, newest first">
              {kept.entries.map((entry) => (
                <EntryRow key={entry.id} change={entry} picked={beside?.id === entry.id} way={historyKey(symbol, entry.id)} onPress={() => (laptop ? setPicked(entry.id) : onOpen(historyKey(symbol, entry.id)))} />
              ))}
            </ListCard>
          ) : null}
          {kept.older ? <Notice headline={`Your history starts on ${writtenDay(KEPT_FROM)}.`} lines={['Lyra did not keep changes before that day, so none can be shown.']} /> : null}
        </BesideList>
      )}
    </div>
  );
}

/** One entry opened from the list of every holding, as a page over it. */
export function ChangePage({ change, onBack }: { change: HoldingChange; onBack: () => void }) {
  return (
    <>
      <HistoryHead shown={change.id} title={TITLE[change.kind]} sub={`${symbolOf(change)} · ${savedWhen(change)}`} mark={<LogoTile symbol={symbolOf(change)} />} onBack={onBack} />
      <ChangeDetail change={change} />
    </>
  );
}
