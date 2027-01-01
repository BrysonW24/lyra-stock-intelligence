'use client';

import { useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { HeadlineFigure, Notice } from '@/components/ScreenKit';
import { AgainstIndexChart } from '@/components/ScreenKitCharts';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import { ClosesNotRead, footDay } from '@/components/radar/OpenedPrice';
import { smallCapsDay } from '@/components/smallcaps/day';
import type { SmallCapCloses } from '@/components/smallcaps/useSmallCapCloses';
import { carriedBy, themeFigures, themeLine, usListed } from '@/components/themes/day';
import { withWeekday } from '@/lib/local-day';
import { PRICE_RANGES, type PriceRange } from '@/lib/price-range';
import { RESEARCH_AS_OF, RESEARCH_MONTH } from '@/lib/research-as-of';
import { formatMove, moveSide } from '@/lib/updates/flat-band';

/** The ranges explore-themes-v3.html gives a theme's chart. */
const RANGES = PRICE_RANGES.filter(({ value }) => value !== '1W');

/** "its 16 companies", or "15 of its 16 companies" where the rest have no US closes to read. */
export const averageOf = (counted: number, companies: number) => `${counted < companies ? `${counted} of ` : ''}its ${companies} companies`;

/**
 * A theme's own first card (explore-themes-v3.html, frame 2): its move on the newest finished day over a dated chart of
 * the plain average of its companies, in percent from the first day. On a laptop it opens beside the list of themes.
 */
export function ThemeToday({ name, companies, read: { status, closes: all, again } }: { name: string; /** The tickers of every company in the theme. */ companies: string[]; read: SmallCapCloses }) {
  const [range, setRange] = useState<PriceRange>('1M');
  const look = 'terminal-panel grid gap-[12px] rounded-panel p-[16px]';
  if (status === 'reading') {
    return (
      <section aria-label={`${name}, the day`} aria-busy className={look}>
        <span className="sr-only">Reading the prices</span>
        <span aria-hidden data-skeleton className={`block h-[72px] w-[60%] ${SKELETON}`} />
        <span aria-hidden data-skeleton className={`block h-[240px] ${SKELETON}`} />
      </section>
    );
  }
  const closes = Object.fromEntries(usListed(companies).flatMap((symbol) => (all[symbol] ? [[symbol, all[symbol]] as const] : [])));
  const on = smallCapsDay(closes);
  const figures = on ? themeFigures(companies, closes, on) : null;
  // The same element as the card that reads, so focus stays on it when the reader tries again.
  if (!on && again) return <section aria-label={`${name}, prices not read`}><ClosesNotRead again={again} line="Lyra could not read this theme's prices." /></section>;
  if (!on) return <Notice kind="trouble" icon={CircleAlert} headline="Data unavailable" lines={["Lyra could not read this theme's prices.", 'Nothing is shown in their place.']} />;
  if (!figures) return <Notice kind="info" headline="Too few prices for an average" lines={[`Lyra read a month of closes for too few of its ${companies.length} companies.`]} />;
  const carried = carriedBy(companies, closes, on);
  const chosen = RANGES.find(({ value }) => value === range) ?? RANGES[0]!;
  const line = themeLine(companies, closes, on, chosen.days);
  const [first, newest, change] = [line?.dates[0], line?.dates.at(-1), line?.own.at(-1)];
  return (
    <section aria-label={`${name}, the day`} className={look}>
      <HeadlineFigure label={`${name}, ${withWeekday(on.day)}`} value={formatMove(figures.move)} valueTone={moveSide(figures.move)} note={`Average of ${averageOf(figures.counted, companies.length)}`} />
      {carried ? (
        <div className="text-sub text-ink-2">
          <p>{`${carried.symbol} moved it most: ${formatMove(carried.move)}.`}</p>
          <p>{`Without it, the average is ${formatMove(carried.others)}.`}</p>
        </div>
      ) : null}
      <SpanSwitch label="Range" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
      {line && first && newest && change !== undefined ? (
        <>
          <AgainstIndexChart
            own={line.own}
            days={[first, line.dates[Math.floor((line.dates.length - 1) / 2)]!, newest].map((date) => footDay(date, newest))}
            label={`The average of ${line.names} companies in ${name} over ${chosen.words}: ${formatMove(change)}`}
          />
          <div className="text-xs text-ink-3">
            <p>{`${formatMove(change)} over ${chosen.words}, the average of ${line.names} companies.`}</p>
            <p>Daily closes: Yahoo Finance</p>
            {/* A line from before the companies were chosen is not a record of the choice. */}
            {first.slice(0, 7) < RESEARCH_MONTH ? (
              <>
                <p>This research was written in {RESEARCH_AS_OF}.</p>
                <p>The line before then was already known.</p>
              </>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <p className="flex h-[136px] items-center text-sub text-ink-2">Too few of these companies have closes this far back.</p>
          <p className="text-xs text-ink-3">Daily closes: Yahoo Finance</p>
        </>
      )}
    </section>
  );
}
