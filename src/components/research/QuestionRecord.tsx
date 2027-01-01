'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Action, CompareTable, ListCard, Notice, PlainRow, SourceLine, Tag, TextAction } from '@/components/ScreenKit';
import { ConfirmSheet, PageHeader, Segmented } from '@/components/ScreenKitForms';
import { TickerLogo } from '@/components/TickerLogo';
import { EvidenceTimeline, countWords, sideWords } from '@/components/research/EvidenceTimeline';
import { ArchiveQuestionSheet, EditQuestionSheet, limitWords } from '@/components/research/QuestionSheets';
import { sourcesFor } from '@/components/research/QuestionRow';
import { NotRead } from '@/components/research/QuestionsList';
import { figuresOf, listed, lookWords, stampDay } from '@/components/research/question-words';
import type { CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { endedListing } from '@/lib/ended-listings';
import { formatSharePrice, formatSignedPercent } from '@/lib/format';
import type { Split } from '@/lib/holding-splits';
import { howItWorks } from '@/lib/how-it-works-links';
import { dayLabel, localDayIso, noYear } from '@/lib/local-day';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import {
  bringBack, count, crossedOnes, deleteQuestion, limitDay, needsScoreDays, newOnes, OUTCOME_WORDS, seenLimits, SIDE_WORDS, sortEvidence, storeHits, tickerNow, withHits,
  type Evidence, type Figures, type Limit, type ResearchQuestion, type Side,
} from '@/lib/research-questions';
import { splitFactorSince } from '@/lib/saved-price-since';
import { tradeCurrency } from '@/lib/symbols';
import { readPrices, useEvidence, useQuestions, useScoreDays, type Prices } from '@/lib/use-research-questions';
import type { DashboardData } from '@/types/scanner';

const PANEL = 'terminal-panel rounded-panel p-[16px]';
const SIDES = (Object.keys(SIDE_WORDS) as Side[]).map((value) => ({ value, label: SIDE_WORDS[value] }));
const DOT: Record<Side, string> = { backs: 'bg-series-1', weakens: 'bg-series-2', neither: 'border border-ink-3' };

/** A year of closes and the splits since the save, for one company. `closes` and `splits` are null when they were not read. */
function usePrices(symbol: string | null): { closes: ClosesBySymbol[string]; splits: Split[] | null; reading: boolean } {
  const [read, setRead] = useState<(Prices & { symbol: string }) | null>(null);
  useEffect(() => {
    if (!symbol) return;
    let live = true;
    void readPrices([symbol]).then((prices) => { if (live) setRead({ symbol, ...prices[symbol]! }); });
    return () => { live = false; };
  }, [symbol]);
  const mine = read?.symbol === symbol ? read : null;
  return { closes: mine?.closes ?? null, splits: mine?.splits ?? null, reading: symbol !== null && !mine };
}

const Words = ({ title, href, children }: { title: string; href?: string; children: ReactNode }) => (
  <div className="min-w-0">
    {href && /^https?:\/\//.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 break-words py-[10px] text-body text-ink underline decoration-line-strong underline-offset-2 hover:text-blue-info">{title}</a>
    ) : <p className="break-words py-[4px] text-body text-ink">{title}</p>}
    <p className="break-words text-small text-ink-3">{children}</p>
  </div>
);

/** One press sorts it. What could not be stored is said under the piece it was pressed on. */
function ToSort({ id, piece }: { id: string; piece: Evidence }) {
  const [failed, setFailed] = useState(false);
  return (
    <li className="grid gap-[8px] border-b border-line py-[12px] last:border-b-0">
      <Words title={piece.title} href={piece.href}>{`${piece.source} · ${noYear(piece.day)}`}</Words>
      <Segmented<Side | ''> label={`Sort: ${piece.title}`} value="" onChange={(side) => setFailed(!sortEvidence(id, piece.id, side || null))} options={SIDES} />
      {failed ? <p role="alert" className="text-sm text-negative">This was not saved, so try again.</p> : null}
    </li>
  );
}

function Sorted({ id, piece, fixed }: { id: string; piece: Evidence; fixed: boolean }) {
  const [failed, setFailed] = useState(false);
  const side = piece.side!;
  return (
    <li className="border-b border-line py-[8px] last:border-b-0">
      <div className="flex items-start justify-between gap-[12px]">
        <Words title={piece.title} href={piece.href}>{`${piece.source} · ${noYear(piece.day)}`}</Words>
        <div className="flex shrink-0 flex-col items-end">
          <span className="inline-flex items-center gap-[6px] pt-[10px] text-small text-ink-2">
            <span aria-hidden className={`h-[10px] w-[10px] rounded-full ${DOT[side]}`} />
            {SIDE_WORDS[side]}
          </span>
          {fixed ? null : <TextAction label="Change" ariaLabel={`Sort again: ${piece.title}`} onClick={() => setFailed(!sortEvidence(id, piece.id, null))} />}
        </div>
      </div>
      {failed ? <p role="alert" className="text-sm text-negative">This was not saved, so try again.</p> : null}
    </li>
  );
}

/** A limit's bar runs to today's figure and the upright line is the limit. A line of the reader's own has no bar. */
function LimitRow({ limit, symbol, now, checked, reading, factor, gone, wholeTime, scan }: {
  limit: Limit;
  symbol: string;
  now: Figures;
  checked: boolean;
  reading: boolean;
  factor: number | null;
  /** The company no longer trades on its own. */
  gone: boolean;
  /** The closes read go back to the day the limit counts from. */
  wholeTime: boolean;
  /** The scan was read, so a score it does not have is not there to check. */
  scan: boolean;
}) {
  if (limit.kind === 'own') {
    const name = limitWords(limit, symbol);
    return (
      <li className="grid gap-[4px] py-[8px]">
        <div className="flex items-start justify-between gap-[12px]"><p className="min-w-0 break-words text-body text-ink">{name}</p><Tag>Yours</Tag></div>
        <p className="text-small text-ink-3">You check this one.</p>
      </li>
    );
  }
  const at = limit.kind === 'price' ? now.price : now.score;
  // The limit was typed in the shares of the day it was saved, and the price is in today's.
  const line = limit.kind === 'price' ? limit.under / (factor ?? 1) : limit.under;
  const split = line !== limit.under;
  const name = limitWords(split ? { ...limit, under: Math.round(line * 100) / 100 } : limit, symbol);
  const top = limit.kind === 'score' ? 100 : Math.max(line, at ?? 0) * 1.1;
  const under = at !== undefined && at < line;
  const state = limit.hit ? `Happened ${noYear(limit.hit.day)}`
    : gone ? 'No longer watched'
    : limit.kind === 'score' && at === undefined && scan ? 'No score to check'
    : at === undefined || (limit.kind === 'price' && !checked) ? (reading ? 'Checking' : 'Not checked just now')
      : under ? 'Under it now'
        : limit.kind === 'score' && !checked ? (reading ? 'Checking' : 'Not at the last close')
          : wholeTime ? 'Not happened' : limit.kind === 'score' ? 'Not in the last three months' : 'Not in the last year';
  return (
    <li className="grid gap-[8px] py-[8px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-[12px]"><p className="text-body text-ink">{name}</p><p className="text-small text-ink-2">{state}</p></div>
      {at === undefined ? null : (
        <span aria-hidden className="relative block h-[8px] rounded-full bg-well">
          <span className="absolute inset-y-0 left-0 rounded-full bg-blue" style={{ width: `${Math.min(100, (at / top) * 100)}%` }} />
          <span className="absolute top-[-4px] h-[16px] w-[2px] bg-ink" style={{ left: `${Math.min(99, (line / top) * 100)}%` }} />
        </span>
      )}
      {split ? <p className="text-small text-ink-3">{`You typed ${limitWords(limit, symbol).replace(/^Closes under /, '')}, before a share split.`}</p> : null}
    </li>
  );
}

/**
 * How a limit stood when its question was archived. A price is held to its limit only when both are known to be in the
 * same shares: the archive keeps one split count, from the save, and a limit typed later counts from its own day.
 */
function endedAs(limit: Limit, then: Figures, factor: number | null): string {
  if (limit.kind === 'own') return 'Yours';
  if (limit.hit) return `Happened ${noYear(limit.hit.day)}`;
  const at = limit.kind === 'price' ? then.price : then.score;
  if (at === undefined) return 'Not seen';
  if (limit.kind === 'score') return at < limit.under ? 'Under it then' : 'Not seen';
  if (factor === null || (limit.since && factor !== 1)) return 'Not checked';
  return at < limit.under / factor ? 'Under it then' : 'Not seen';
}

const Outline = () => (
  <div aria-hidden data-question-outline className={`${PANEL} grid gap-[12px]`}>
    <span className="h-[20px] w-[70%] rounded-control bg-well" />
    <span className="h-[144px] rounded-control bg-well" />
    <span className="h-[52px] rounded-control bg-well" />
  </div>
);

export function QuestionRecord({ id, current, mode, unavailable }: { id: string; current: Record<string, CurrentSnapshot>; mode: DashboardData['mode']; unavailable: boolean }) {
  const read = useQuestions();
  const item = read?.items.find((one) => one.id === id);
  if (read === null) return <><PageHeader title="Your question" backHref="/saved?show=questions" /><Outline /></>;
  if (!item) {
    return (
      <>
        <PageHeader title="Your question" backHref="/saved?show=questions" />
        {read.state === 'read'
          ? <Notice headline="This question is not on this device." lines={['Questions are kept on the device they were saved on.']} link={{ label: 'Your questions', href: '/saved?show=questions' }} />
          : <NotRead />}
      </>
    );
  }
  return <Opened key={item.id} item={item} state={read} current={current} mode={mode} unavailable={unavailable} />;
}

function Opened({ item, state, current, mode, unavailable }: { item: ResearchQuestion; state: NonNullable<ReturnType<typeof useQuestions>>; current: Record<string, CurrentSnapshot>; mode: DashboardData['mode']; unavailable: boolean }) {
  const router = useRouter();
  const closed = item.closed;
  const symbol = tickerNow(item.symbol);
  const ended = endedListing(item.symbol);
  const shown = symbol ?? item.symbol;
  const { looks, looking, keeps, again } = useEvidence(state, item.symbol);
  const { closes, splits, reading } = usePrices(closed ? null : symbol);
  const [sheet, setSheet] = useState<'edit' | 'archive' | 'delete' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const savedDay = item.atSave.priceDay ?? localDayIso(new Date(item.savedAt));
  const factorSince = useMemo(() => (day: string) => (splits ? splitFactorSince(splits, day, null) : null), [splits]);
  const factor = closed ? closed.factor ?? null : factorSince(savedDay);
  // The scan's figures, or the last finished close for a company outside the scan.
  const now: Figures = useMemo(() => {
    if (closed) return closed.now;
    const scan = unavailable || !symbol ? {} : figuresOf(current[symbol]);
    if (scan.price !== undefined || !closes) return scan;
    const last = closes.dates.length - 1;
    const close = closes.closes[last];
    return typeof close === 'number' && close > 0 ? { ...scan, price: close, priceDay: closes.dates[last]! } : scan;
  }, [closed, unavailable, symbol, current, closes]);

  const older = !closed && symbol !== null && needsScoreDays(item, now);
  const { days: scoresBySymbol } = useScoreDays(older ? symbol : '');
  const pastScores = symbol ? scoresBySymbol[symbol] : undefined;
  const limits = useMemo(() => (closed ? item.limits : withHits(item, closes ?? null, factorSince, now, pastScores ?? null)), [closed, item, closes, factorSince, now, pastScores]);
  const readFrom = (limit: Limit) => (limit.kind === 'score' ? pastScores?.[0]?.day : closes?.dates[0]);
  // A crossing is kept, so it is still said once the price comes back.
  const crossed = crossedOnes(limits).some((limit) => limit.hit.unseen || !item.limits.includes(limit));
  useEffect(() => {
    if (crossed) storeHits(item.id, seenLimits(limits));
  }, [crossed, item.id, limits]);

  const money = (price: number) => formatSharePrice(price, tradeCurrency(shown));
  const fresh = newOnes(item);
  const early = closed ? [] : item.evidence.filter((piece) => piece.early && !piece.side);
  const sorted = item.evidence.filter((piece) => piece.side);
  const found = lookWords(item, symbol ? looks.get(symbol) : undefined, looking || looks.size === 0);
  const hits = closed ? [] : crossedOnes(limits);
  const watched = limits.some((limit) => limit.kind !== 'own');
  const nowParts = [
    limits.some(({ kind }) => kind === 'price') && now.price !== undefined ? money(now.price) : null,
    limits.some(({ kind }) => kind === 'score') && now.score !== undefined ? String(now.score) : null,
  ].filter((part) => part !== null);

  const change = item.atSave.price !== undefined && now.price !== undefined && factor !== null
    ? (now.price / (item.atSave.price / factor) - 1) * 100 : null;
  const days = (...from: (string | undefined)[]) => listed([...new Set(from.filter((day): day is string => Boolean(day)))].map(dayLabel));
  const priceDays = days(item.atSave.priceDay, now.priceDay);
  const scoreDays = days(item.atSave.scoreDay, now.scoreDay);
  const nowLabel = closed ? noYear(localDayIso(new Date(closed.at))) : 'Now';
  const savedLabel = noYear(localDayIso(new Date(item.savedAt)));

  const thenAndNow = (
    <section aria-label="When you saved it, and now" className={PANEL}>
      <h2 className="pb-[4px] text-body font-[650] text-ink">{closed ? 'When you saved it, and when it closed' : 'When you saved it, and now'}</h2>
      <CompareTable
        caption={`Price and score on ${savedLabel} and ${closed ? nowLabel : 'now'}`}
        // The same two words on both would draw one column.
        names={[savedLabel, nowLabel === savedLabel ? `${nowLabel}, closed` : nowLabel]}
        rows={[
          { measure: 'Price', values: [{ text: item.atSave.price !== undefined ? money(item.atSave.price) : 'Not kept' }, { text: now.price !== undefined ? money(now.price) : closed ? 'Not kept' : symbol === null ? 'None' : 'Not read' }] },
          { measure: 'Score', values: [{ text: item.atSave.score !== undefined ? String(item.atSave.score) : 'Not kept' }, { text: now.score !== undefined ? String(now.score) : closed ? 'Not kept' : unavailable ? 'Not read' : 'None' }] },
        ]}
      />
      <div className="grid gap-[4px] pt-[8px] text-small text-ink-3">
        {priceDays ? <p>{`${priceDays === scoreDays ? 'Prices and scores' : 'Prices'} of ${priceDays}.`}</p> : null}
        {scoreDays && scoreDays !== priceDays ? <p>{`Scores of ${scoreDays}.`}</p> : null}
        {change === null ? null : <p>{Math.abs(change) < 0.05 ? 'The price is about the same.' : `The price is ${change > 0 ? 'up' : 'down'} ${formatSignedPercent(Math.abs(change)).replace(/^[+-]/, '')}.`}</p>}
        {(closed ? factor === null : !reading && symbol && splits === null) && item.atSave.price !== undefined && now.price !== undefined ? <p>The change is not shown, because share splits could not be checked.</p> : null}
        {factor !== null && factor !== 1 ? <p>A share split after the save is counted in the change, not in these two prices.</p> : null}
      </div>
    </section>
  );

  const evidence = sorted.length > 0 ? (
    <ListCard title={closed ? 'The evidence' : 'Evidence so far'}>{sorted.map((piece) => <Sorted key={piece.id} id={item.id} piece={piece} fixed={Boolean(closed)} />)}</ListCard>
  ) : null;
  const act = (done: boolean, words: string, then?: () => void) => {
    setProblem(done ? null : words);
    if (done) then?.();
  };

  return (
    <>
      <PageHeader
        title={closed ? 'Archived' : 'Your question'}
        sub={closed ? `${shown} · ${noYear(localDayIso(new Date(item.savedAt)))} to ${nowLabel}` : `${shown} · saved ${stampDay(item.savedAt)}`}
        backHref={closed ? '/saved?show=archive' : '/saved?show=questions'}
        mark={<TickerLogo symbol={shown} companyName={item.company} size={36} drawn />}
      />
      {state.state === 'unread' ? <NotRead /> : null}
      {!closed && ended ? (
        <Notice headline={ended.now ? `${ended.symbol} is now ${ended.now}.` : `${ended.short}.`} lines={ended.now ? [ended.sentence, 'Your question moved with it.'] : [ended.sentence, 'Your question is kept as it was.']} />
      ) : null}
      {hits.length > 0 ? (
        <Notice
          kind="caution"
          headline={hits.length === 1 ? 'One thing that would weaken it has happened.' : `${hits.length} things that would weaken it have happened.`}
          lines={hits.map((limit) => (limit.kind === 'price'
            ? `${shown} closed at ${money(limit.hit.at)} on ${dayLabel(limit.hit.day)}, under your ${money(limit.hit.under ?? limit.under)}.`
            : `${shown} scored ${limit.hit.at} at the close of ${dayLabel(limit.hit.day)}, under your ${limit.under}.`))}
        />
      ) : null}
      {problem ? <Notice kind="trouble" headline={problem} lines={['Nothing was changed, so try again.']} /> : null}

      {/* A phone reads one column in the drawn order. A laptop has two, side by side. */}
      <div className="grid gap-[12px] lg:grid-cols-2 lg:items-start">
        <div className="contents lg:grid lg:gap-[12px]">
          <section aria-label="Your question" className={`${PANEL} order-1 min-w-0 lg:order-none`}>
            <div className="flex flex-wrap items-start justify-between gap-[8px]">
              <h2 className="min-w-0 break-words text-title font-bold leading-tight text-ink">{item.question}</h2>
              {closed ? <Tag kind={closed.outcome === 'held' ? 'good' : 'info'}>{OUTCOME_WORDS[closed.outcome]}</Tag> : null}
            </div>
            <div className="mt-[16px]"><EvidenceTimeline item={item} /></div>
            {closed ? null : (
              <div role="status" className="mt-[12px]">
                {found.kind === 'trouble' ? null : <p className="text-body font-semibold text-ink">{found.headline}</p>}
                {found.kind !== 'trouble' && found.line ? <p className="text-small text-ink-3">{found.line}</p> : null}
                {found.missing ? <p className="text-small text-ink-3">{found.missing}</p> : null}
                <p className="text-small text-ink-2">{found.kind === 'trouble' ? `${countWords(item)}.` : `So far, ${sideWords(item).join(' and ')}.`}</p>
              </div>
            )}
          </section>
          {!closed && found.kind === 'trouble' ? (
            <div className="order-2 grid gap-[8px] lg:order-none">
              <Notice kind="caution" headline={found.headline} lines={[...(found.line ? [found.line] : []), 'Not known if anything is new.']} />
              <Action quiet wide onClick={again} disabled={looking}>{looking ? 'Checking' : 'Try again'}</Action>
            </div>
          ) : null}
          {!closed && !keeps ? <div className="order-2 lg:order-none"><Notice kind="trouble" headline="New evidence was not saved." lines={['This device would not store it.', 'What you had is still here.']} /></div> : null}
          {!closed && fresh.length > 0 ? (
            <div className="order-2 min-w-0 lg:order-none"><ListCard title="New, for you to sort">{fresh.map((piece) => <ToSort key={piece.id} id={item.id} piece={piece} />)}</ListCard></div>
          ) : null}
          {early.length > 0 ? (
            <div className="order-6 min-w-0 lg:order-none"><ListCard title="From before you saved it" sub="Sort any that matter to your question.">{early.map((piece) => <ToSort key={piece.id} id={item.id} piece={piece} />)}</ListCard></div>
          ) : null}
          {evidence ? <div className="order-5 min-w-0 lg:order-none">{evidence}</div> : null}
        </div>

        <div className="contents lg:grid lg:gap-[12px]">
          {closed ? (
            <div className="order-2 min-w-0 lg:order-none">
              <ListCard label="How it turned out">
                <PlainRow name="Backed it" value={String(count(item, 'backs'))} />
                <PlainRow name="Weakened it" value={String(count(item, 'weakens'))} />
              </ListCard>
            </div>
          ) : null}
          {closed?.why ? <section aria-label="What you wrote" className={`${PANEL} order-2 lg:order-none`}><h2 className="text-body font-[650] text-ink">What you wrote</h2><p className="mt-[8px] break-words text-body text-ink-2">{closed.why}</p></section> : null}
          {limits.length > 0 && !closed ? (
            <div className="order-3 min-w-0 lg:order-none">
              <ListCard title="What would weaken it" foot={watched && nowParts.length > 0 ? ['The upright line is your limit.', `Now ${listed(nowParts)}.`] : undefined}>
                {limits.map((limit, index) => <LimitRow key={index} limit={limit} symbol={shown} now={now} checked={limit.kind === 'score' ? Boolean(pastScores) : Boolean(closes) && splits !== null} reading={limit.kind === 'score' ? older && pastScores === undefined : reading} factor={factorSince(limitDay(item, limit))} gone={symbol === null} wholeTime={readFrom(limit) !== undefined && readFrom(limit)! <= limitDay(item, limit)} scan={!unavailable} />)}
              </ListCard>
            </div>
          ) : null}
          {closed && limits.length > 0 ? (
            <div className="order-3 min-w-0 lg:order-none">
              <ListCard title="What would have weakened it">
                {limits.map((limit, index) => <PlainRow key={index} name={limitWords(limit, shown)} value={endedAs(limit, now, factor)} />)}
              </ListCard>
            </div>
          ) : null}
          <div className="order-4 min-w-0 lg:order-none">{thenAndNow}</div>
          {item.sources?.length ? (
            <div className="order-6 min-w-0 lg:order-none">
              <ListCard title="Read for the answer you saved">{item.sources.map((source) => <PlainRow key={source.name} name={source.name} second={source.detail} />)}</ListCard>
            </div>
          ) : null}
          <div data-stack className="order-7 grid grid-cols-2 gap-[8px] lg:order-none">
            {closed ? (
              <>
                <Action quiet onClick={() => act(bringBack(item.id), 'This was not brought back.')}>Bring back</Action>
                <Action quiet onClick={() => setSheet('delete')}>Delete</Action>
              </>
            ) : (
              <>
                <Action quiet onClick={() => setSheet('edit')}>Edit</Action>
                <Action quiet onClick={() => setSheet('archive')}>Archive</Action>
              </>
            )}
          </div>
        </div>
      </div>
      <SourceLine lines={closed ? [{ text: `Kept as it stood on ${nowLabel}.` }, { text: 'Nothing new is added here.' }] : sourcesFor(mode)} href={howItWorks('watchlistPortfolio')} />

      {closed ? (
        <ConfirmSheet
          open={sheet === 'delete'}
          title="Delete this question?"
          loss="The question, its evidence and what you wrote are deleted from this device."
          lines={['This cannot be undone.']}
          confirmLabel="Delete this question"
          onClose={() => setSheet(null)}
          onConfirm={() => { setSheet(null); act(deleteQuestion(item.id), 'This was not deleted.', () => router.replace('/saved?show=archive')); }}
        />
      ) : (
        <>
          <EditQuestionSheet item={item} symbol={shown} open={sheet === 'edit'} onClose={() => setSheet(null)} />
          <ArchiveQuestionSheet item={item} now={now} factor={factor} open={sheet === 'archive'} onClose={() => setSheet(null)} />
        </>
      )}
    </>
  );
}
