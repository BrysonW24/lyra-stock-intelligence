'use client';

import { useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, SearchX } from 'lucide-react';
import { useOpenedRow } from '@/components/data/useOpenedRow';
import { useBeside } from '@/components/radar/Beside';
import { Action, EmptyState, HeadlineFigure, ICON, Notice, SourceLine } from '@/components/ScreenKit';
import { ChartKeys } from '@/components/ScreenKitCharts';
import { SheetHead } from '@/components/ScreenKitForms';
import { noYear, writtenDay } from '@/lib/local-day';
import type { ComparedPart, FilingComparison, PassageChange, Run, Source } from '@/lib/sec/filing-comparison';
import { againstWords, changeWords, countWords, counts, shareWords, unmatchedWords, yearOf } from './changes-words';

const DASHES = 40;
const ACROSS = 8;

/** One version of a part as five lines of dashes, coloured by the share of its words that differ. A dashed box when it was not matched. */
function PartPicture({ part, side }: { part: ComparedPart; side: 'removed' | 'added' }) {
  const lit = part[side] > 0 ? Math.max(1, Math.round(part[side] * DASHES)) : 0;
  const from = Math.floor((DASHES - lit) / 2);
  return (
    <svg aria-hidden viewBox="0 0 64 34" className="w-[52px] min-[360px]:w-[64px]">
      {part.state === 'unmatched' ? <rect x="2" y="2" width="60" height="30" rx="4" strokeDasharray="4 3" className="fill-none stroke-ink-3" /> : (
        Array.from({ length: DASHES }, (_, at) => (
          <rect
            key={at}
            x={0.5 + (at % ACROSS) * 8}
            y={1 + Math.floor(at / ACROSS) * 7}
            width="6.5"
            height="4"
            rx="1.5"
            className={at >= from && at < from + lit ? (side === 'added' ? 'fill-series-1' : 'fill-series-2') : 'fill-line-strong'}
          />
        ))
      )}
    </svg>
  );
}

const COLUMNS = 'grid w-full grid-cols-[64px_minmax(0,1fr)_64px] items-center text-center min-[360px]:grid-cols-[80px_minmax(0,1fr)_80px]';
const PAGE = 'grid h-full place-items-center border-x border-line-strong py-[9px]';

function PartsCard({ comparison, picked, onOpen }: { comparison: FilingComparison; picked?: string; onOpen: (id: string) => void }) {
  const { parts, form, filed, earlier } = comparison;
  const { all, changed, unmatched } = counts(parts);
  return (
    <section aria-label="Each part" className="terminal-panel rounded-panel">
      <div className="px-[16px] pb-[8px] pt-[12px]">
        <HeadlineFigure label={`Since ${againstWords(form)}`} value={changed ? `${changed} of ${all}` : 'No words changed'} />
        <p className="mt-[2px] text-sub text-ink-2">
          {changed ? countWords(parts) : `${all - unmatched} of ${all} parts matched`}
        </p>
      </div>
      <div className={`${COLUMNS} px-[16px]`}>
        {[earlier!.filed, filed].map((day, at) => (
          <p key={at} className={`rounded-t-control border border-b-0 border-line-strong pb-[2px] pt-[6px] leading-[1.2] ${at ? 'col-start-3' : ''}`}>
            <span className="block text-body font-semibold text-ink">{yearOf(day)}</span>
            <span className="block text-small text-ink-3">{noYear(day)}</span>
          </p>
        ))}
      </div>
      <ul>
        {parts.map((part, at) => {
          const end = at === parts.length - 1 ? ' rounded-b-control border-b' : '';
          return (
            <li key={part.id}>
              <button type="button" onClick={() => onOpen(part.id)} aria-current={part.id === picked ? 'true' : undefined} className={`${COLUMNS} min-h-[52px] px-[16px] hover:bg-well ${part.id === picked ? 'xl:bg-blue-tint' : ''}`}>
                <span className={PAGE + end}><PartPicture part={part} side="removed" /></span>
                <span className="min-w-0 break-words px-[6px] leading-[1.25]">
                  <span className="block text-sub font-semibold text-ink">{part.name}</span>{' '}
                  <span className="block text-small text-ink-3">{shareWords(part)}</span>
                </span>
                <span className={PAGE + end}><PartPicture part={part} side="added" /></span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="px-[16px] pb-[12px] pt-[12px]"><ChartKeys label="What the colours mean" keys={[{ name: 'Taken out', slot: 1 }, { name: 'New', slot: 0 }]} /></div>
    </section>
  );
}

function SecLink({ source, children }: { source: Source; children: ReactNode }) {
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-[2px] text-sub text-blue-info underline underline-offset-2 hover:text-ink">
      {children}
      <ArrowUpRight aria-hidden size={12} strokeWidth={ICON.stroke} />
    </a>
  );
}

function Words({ runs, side }: { runs: Run[]; side: 'before' | 'after' }) {
  return runs.map(([text, differs], at) => {
    if (!differs) return <span key={at}>{text}</span>;
    return side === 'after'
      ? <ins key={at} className="bg-blue-tint px-[2px] py-[1px] no-underline shadow-[inset_0_-2px_0_rgb(var(--lyra-series-1-rgb))]">{text}</ins>
      : <del key={at} className="bg-accent-tint px-[2px] py-[1px] no-underline">{text}</del>;
  });
}

function Version({ side, runs, source }: { side: 'before' | 'after'; runs: Run[] | null; source: Source }) {
  const now = side === 'after';
  return (
    <div className={`min-w-0 px-[16px] py-[12px] ${now ? 'border-t border-line xl:border-l xl:border-t-0' : ''}`}>
      <p className="flex flex-wrap items-baseline justify-between gap-x-[8px]">
        <span className="text-body font-semibold text-ink">{now ? 'Now' : 'Then'}</span>
        <span className="text-small text-ink-3">Filed {writtenDay(source.filed)}</span>
      </p>
      {runs ? (
        <>
          <blockquote className={`mt-[6px] break-words border-l-[3px] pl-[12px] text-body leading-[1.5] text-ink ${now ? 'border-series-1' : 'border-series-2'}`}><Words runs={runs} side={side} /></blockquote>
          <SecLink source={source}>Read it at the SEC</SecLink>
        </>
      ) : <p className="pt-[6px] text-body text-ink-3">Not in this part</p>}
    </div>
  );
}

const STEP = '!w-11 !px-0';

function Changes({ part, before, after }: { part: ComparedPart; before: Source; after: Source }) {
  const [at, setAt] = useState(0);
  const change = part.changes[at] as PassageChange;
  const last = part.changes.length - 1;
  const said = changeWords(change, part);
  return (
    <>
      <div className="flex items-center justify-between">
        <Action quiet className={STEP} disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeft aria-hidden size={ICON.body} strokeWidth={ICON.stroke} /><span className="sr-only">Change before</span></Action>
        <p aria-live="polite" className="text-body font-semibold text-ink">Change {at + 1} of {part.total}</p>
        <Action quiet className={STEP} disabled={at === last} onClick={() => setAt(at + 1)}><ChevronRight aria-hidden size={ICON.body} strokeWidth={ICON.stroke} /><span className="sr-only">Next change</span></Action>
      </div>
      {part.total > part.changes.length && at === last ? <p className="text-small text-ink-3">Lyra keeps the first {part.changes.length} of {part.total} changes</p> : null}
      <section aria-label="Then and now" className="terminal-panel grid rounded-panel xl:grid-cols-2">
        <Version side="before" runs={change.before} source={before} />
        <Version side="after" runs={change.after} source={after} />
      </section>
      <Notice headline={said.headline} lines={[said.line]} />
    </>
  );
}

function OpenedPart({ part, comparison }: { part: ComparedPart; comparison: FilingComparison }) {
  const before = part.before ?? comparison.earlier!;
  const after = part.after ?? { filed: comparison.filed, url: comparison.url };
  if (part.state === 'changed') return <Changes part={part} before={before} after={after} />;
  return (
    <>
      {part.state === 'same' ? <Notice headline="No words changed in this part." /> : (
        <section aria-label={part.name} className="terminal-panel rounded-panel">
          <EmptyState icon={SearchX} group="research" line="Lyra could not match this part" second={unmatchedWords(part, comparison.earlier!.filed, comparison.filed)} />
        </section>
      )}
      <Action quiet wide external href={before.url}>Open the {yearOf(before.filed)} report</Action>
      <Action quiet wide external href={after.url}>Open the {yearOf(after.filed)} report</Action>
    </>
  );
}

/**
 * Two reports of one company, part by part (filing-compare-v3.html). On a phone a part opens as a view of its own; on
 * a laptop it is beside the list, which starts with the first part that changed. `children` is what stands above both:
 * the page's name, and a corrected report's notice.
 */
export function ReportChanges({ comparison, read, children }: { comparison: FilingComparison; /** "30 Dec 2026" */ read: string; children: ReactNode }) {
  const { parts, symbol } = comparison;
  const beside = useBeside();
  const { opened, open, close, list, view } = useOpenedRow(beside, parts.map(({ id }) => id));
  const asked = parts.find(({ id }) => id === opened);
  const shown = asked ?? parts.find(({ state }) => state === 'changed');
  return (
    <>
      <div className={asked ? 'hidden xl:block' : undefined}>{children}</div>
      <div className={shown ? 'xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]' : undefined}>
        {shown ? (
          <div ref={view} tabIndex={-1} className={`min-w-0 space-y-3 outline-none ${asked ? '' : 'hidden xl:block'}`}>
            <div className="xl:hidden"><SheetHead title={shown.name} sub={`${symbol} · ${shown.official}`} onBack={close} /></div>
            <div className="hidden xl:block">
              <h2 className="text-title font-bold text-ink">{shown.name}</h2>
              <p className="text-sub text-ink-3">{shown.official}</p>
            </div>
            <OpenedPart key={shown.id} part={shown} comparison={comparison} />
          </div>
        ) : null}
        <div ref={list} className={`min-w-0 space-y-3 ${asked ? 'hidden xl:block' : ''}`}>
          <PartsCard comparison={comparison} picked={shown?.id} onOpen={open} />
          <SourceLine lines={[
            { text: `Reports: SEC EDGAR, read ${read}` },
            { text: 'Tables of figures are not compared.' },
            { text: 'New words do not always mean new news.' },
          ]} />
        </div>
      </div>
    </>
  );
}
