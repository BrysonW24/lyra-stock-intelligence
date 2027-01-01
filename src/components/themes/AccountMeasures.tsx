'use client';

/**
 * A theme's companies as bars from one nought line, by sales growth or by profit kept (theme-company-figures-v3.html).
 * A phone shows one measure at a time with a switch; a laptop shows both, so it has none.
 */
import { useState } from 'react';
import { HeadlineFigure, PlainRow } from '@/components/ScreenKit';
import { Segmented } from '@/components/ScreenKitForms';
import { writtenDay } from '@/lib/local-day';
import type { AccountRow, Measure } from '@/lib/theme-accounts';

const FIRST = 6;
/** A company with almost no sales the year before can grow 3,000%, and on its scale every other bar would vanish. */
const BAR_END = 100;

const WORDS: Record<Measure, { title: string; about: string; none: string }> = {
  growth: { title: 'Sales growth', about: 'Last full year against the year before', none: 'No sales growth given' },
  profit: { title: 'Profit kept', about: 'Profit out of each US$100 of sales, before interest and tax, last full year', none: 'No such profit figure given' },
};
const CARD = 'terminal-panel rounded-panel';

/** The companies with this figure, highest first. */
export const rankedRows = (rows: readonly AccountRow[], measure: Measure): AccountRow[] =>
  rows.filter((row) => row[measure] !== null).sort((a, b) => b[measure]! - a[measure]! || a.symbol.localeCompare(b.symbol));

/** "+53%", "-11%", "0%": a whole percent, and only growth has a plus. */
export function wholePercent(value: number, measure: Measure): string {
  const whole = Math.round(value);
  const size = `${Math.abs(whole).toLocaleString('en-US')}%`;
  return whole < 0 ? `-${size}` : whole > 0 && measure === 'growth' ? `+${size}` : size;
}

const yearWords = (day: string) => `Year to ${writtenDay(day).replace(/^\d+ /, '')}`;

function Head({ measure, className = '' }: { measure: Measure; className?: string }) {
  return (
    <div className={`px-[16px] pt-[12px] ${className}`}>
      <h2 className="text-body font-[650] text-ink">{WORDS[measure].title}</h2>
      <p className="text-xs text-ink-3">{WORDS[measure].about}</p>
    </div>
  );
}

function Bars({ rows, measure, all, onAll, named, className = '' }: { rows: readonly AccountRow[]; measure: Measure; all: boolean; onAll: () => void; /** Companies already named, with their year, in the list beside this one. */ named?: ReadonlySet<string>; className?: string }) {
  const ranked = rankedRows(rows, measure);
  const without = rows.filter((row) => row[measure] === null).map(({ symbol }) => symbol);
  const ends = ranked.map((row) => Math.max(-BAR_END, Math.min(BAR_END, row[measure]!)));
  // One scale for the whole list, so Show all moves no bar.
  const fall = Math.max(0, ...ends.map((end) => -end));
  const span = fall + Math.max(0, ...ends);
  const part = (size: number) => (span > 0 ? (size / span) * 100 : 0);
  const nought = part(fall);
  const notes = [
    ...(ranked.some((row) => Math.abs(row[measure]!) > BAR_END) ? [`Bars stop at ${BAR_END}%`] : []),
    ...(without.length ? [`${WORDS[measure].none}: ${without.join(', ')}`] : []),
  ];
  return (
    <div className={className}>
      {ranked.length > 0 ? (
        <ol aria-label={`${WORDS[measure].title}, highest first`} className="grid gap-[16px] px-[16px] pb-[12px] pt-[4px]">
          {ranked.slice(0, all ? undefined : FIRST).map((row, at) => {
            const end = ends[at]!;
            return (
              <li key={row.symbol} className="grid gap-[6px] text-sub text-ink-2">
                <span className="flex items-baseline justify-between gap-[8px]">
                  <span className="min-w-0 break-words"><b className="font-semibold text-ink">{row.symbol}</b>{named?.has(row.symbol) ? null : <> <span className="text-ink-3">{row.name}</span></>}</span>{' '}
                  <b className="shrink-0 font-semibold tabular-nums text-ink">{wholePercent(row[measure]!, measure)}</b>
                </span>{' '}
                <span aria-hidden className="relative block h-[8px] rounded-full bg-track">
                  {end === 0 ? null : <span data-bar={end > 0 ? 'above' : 'below'} className={`absolute inset-y-0 min-w-[2px] rounded-[2px] ${end > 0 ? 'bg-series-1' : 'bg-ink-3'}`} style={end > 0 ? { left: `${nought}%`, width: `${part(end)}%` } : { right: `${100 - nought}%`, width: `${part(-end)}%` }} />}
                  <span data-nought className="absolute bottom-[-5px] top-[-5px] ml-[-1px] w-[2px] bg-ink" style={{ left: `${nought}%` }} />
                </span>
                {named?.has(row.symbol) ? null : <span className="text-small text-ink-3">{yearWords(row.yearTo)}</span>}
              </li>
            );
          })}
        </ol>
      ) : null}
      {notes.length > 0 ? <p className="px-[16px] pb-[12px] text-small text-ink-3">{notes.map((note) => <span key={note} className="block break-words">{note}</span>)}</p> : null}
      {!all && ranked.length > FIRST ? <ul className="border-t border-line px-[16px]"><PlainRow tall chevron name={`Show all ${ranked.length}`} onClick={onAll} /></ul> : null}
    </div>
  );
}

export function AccountMeasures({ rows, total, missing, noneHref }: { rows: readonly AccountRow[]; total: number; missing: number; noneHref: string }) {
  const [measure, setMeasure] = useState<Measure>('growth');
  const [all, setAll] = useState(false);
  const bars = { rows, all, onAll: () => setAll(true) };
  const named = new Set(rankedRows(rows, 'growth').slice(0, all ? undefined : FIRST).map(({ symbol }) => symbol));
  const profit = measure === 'profit';
  return (
    <div className="grid grid-cols-1 items-start gap-[12px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr] lg:gap-[16px]">
      <section aria-label="Figures read" className={`${CARD} lg:col-start-2 lg:row-start-1`}>
        <div className="px-[16px] pb-[8px] pt-[12px]">
          <HeadlineFigure label="Figures read" value={`${rows.length} of ${total}`} note={<span className="text-sub">companies in this theme</span>} />
        </div>
        {missing > 0 ? <ul className="border-t border-line px-[16px]"><PlainRow tall chevron name={`${missing} with no figures here`} second="See which, and why" href={noneHref} /></ul> : null}
      </section>
      {/* One card on a phone, so the switch keeps its place and its focus. A laptop always shows sales growth here. */}
      <section aria-label="By measure" className={`${CARD} min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1`}>
        <Head measure="growth" className={profit ? 'max-lg:hidden' : ''} />
        {profit ? <Head measure="profit" className="lg:hidden" /> : null}
        <div className="px-[16px] pb-[12px] pt-[8px] lg:pb-0">
          <div className="lg:hidden">
            <Segmented label="What to compare" value={measure} onChange={setMeasure} options={[{ value: 'growth', label: 'Sales growth' }, { value: 'profit', label: 'Profit kept' }]} />
          </div>
        </div>
        <Bars {...bars} measure="growth" className={profit ? 'max-lg:hidden' : ''} />
        {profit ? <Bars {...bars} measure="profit" className="lg:hidden" /> : null}
      </section>
      <section aria-label="Profit kept beside sales growth" className={`${CARD} hidden min-w-0 lg:col-start-2 lg:row-start-2 lg:block`}>
        <Head measure="profit" className="pb-[8px]" />
        <Bars {...bars} measure="profit" named={named} />
      </section>
    </div>
  );
}
