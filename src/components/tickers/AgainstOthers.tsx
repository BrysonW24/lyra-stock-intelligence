'use client';

import { useState } from 'react';
import { HeadlineFigure } from '@/components/ScreenKit';
import { ChartKeys, SplitBar, type SeriesSlot } from '@/components/ScreenKitCharts';
import { Segmented } from '@/components/ScreenKitForms';

export interface SharePart { name: string; pct: number; slot: SeriesSlot }
export interface OthersGroup {
  id: string;
  /** What the switch says: the theme's name, or "Similar companies". */
  label: string;
  /** "of stories about 6 names in Robotics, 25 Sep to 23 Dec". */
  of: string;
  parts: SharePart[];
  months: Array<{ label: string; parts: SharePart[] }>;
}

/** "22%", and never 0% for a name that had a story. */
export const shareWords = (pct: number) => (pct > 0 && pct < 0.5 ? 'under 1%' : `${Math.round(pct)}%`);

/**
 * "Against others" (mockups/news-coverage-v3.html, frame 3): this name's share of the stories about a small group, then
 * the same split month by month. A share of how much is written, never of how good it is. Every name keeps one colour
 * in both, and this one is the page's own.
 */
export function AgainstOthers({ symbol, groups }: { symbol: string; groups: readonly OthersGroup[] }) {
  const [picked, setPicked] = useState(groups[0]?.id);
  const group = groups.find(({ id }) => id === picked) ?? groups[0];
  if (!group) return null;
  const own = (parts: readonly SharePart[]) => parts.find(({ name }) => name === symbol)?.pct ?? 0;
  const bar = (parts: readonly SharePart[]) => parts.map(({ name, pct, slot }) => ({ name, share: pct, tone: slot }));
  const heard = (parts: readonly SharePart[]) => parts.map(({ name, pct }) => `${name} ${shareWords(pct)}`).join(', ');
  // This name first in the bar, as drawn; the names under it run from the most stories to the fewest.
  const first = (parts: readonly SharePart[]) => [...parts].sort((a, b) => Number(b.name === symbol) - Number(a.name === symbol));
  return (
    <section aria-label="Against others" data-testid="talk-others" className="terminal-panel min-w-0 rounded-panel px-[16px] pb-[12px]">
      <h2 className="pt-[12px] text-body font-[650] text-ink">Against others</h2>
      {groups.length > 1 ? <div className="mt-[8px]"><Segmented label="Set beside" value={group.id} onChange={setPicked} options={groups.map(({ id, label }) => ({ value: id, label }))} /></div> : null}
      <div className="mt-[12px]"><HeadlineFigure label={`${symbol}'s share`} value={shareWords(own(group.parts))} note={group.of} /></div>
      <div className="mt-[8px]"><SplitBar size="medium" label={`Share of stories: ${heard(group.parts)}`} parts={bar(first(group.parts))} /></div>
      <div className="mt-[8px]"><ChartKeys label="Each name's share" keys={group.parts.map(({ name, pct, slot }) => ({ name, slot, value: shareWords(pct) }))} /></div>
      {group.months.length > 1 ? (
        <>
          <h3 className="pt-[12px] text-body font-[650] text-ink">{symbol} month by month</h3>
          <ul className="grid gap-[12px] py-[8px]">
            {group.months.map(({ label, parts }) => (
              <li key={label} data-pair-row className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-center gap-[12px] text-sub text-ink-2">
                <span>{label}</span>
                <SplitBar label={`${label}: ${heard(parts)}`} parts={bar(first(parts))} />
                <b className="min-w-[36px] text-right font-semibold tabular-nums text-ink">{shareWords(own(parts))}</b>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="mt-[8px] text-small text-ink-3">A story that names two companies counts once for each.</p>
    </section>
  );
}
