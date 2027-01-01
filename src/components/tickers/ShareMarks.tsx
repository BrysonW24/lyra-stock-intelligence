import { ArrowRight, Split } from 'lucide-react';
import { PlainRow } from '@/components/ScreenKit';
import { DividendCoin } from '@/components/ScreenKitCharts';
import { Sentences } from '@/components/Sentences';
import { TryAgain } from '@/components/TryAgain';
import { DaysTable, MarkCard } from './DotCard';
import type { MarkSpot, MarkStory, ShareMarks } from './share-marks';

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-focus';
interface Pressed {
  spots: MarkSpot[];
  /** The story that is open, if it is one of these. */
  open: string | null;
  onOpen: (id: string | null) => void;
}
const isOpen = ({ ids }: MarkSpot, open: string | null) => open !== null && ids.includes(open);

/** Each split as an upright line in the plot, its tag above it. The tag slides so it never leaves the plot. Goes in the chart's `over`. */
export function SplitLines({ spots, open, onOpen }: Pressed) {
  return spots.map((spot) => {
    const on = isOpen(spot, open);
    return (
      <span key={spot.ids[0]}>
        {spot.lefts.map((left, at) => (
          <span key={at} aria-hidden data-split-line className="pointer-events-none absolute inset-y-0 border-l-2 border-dashed border-series-1" style={{ left: `${left.toFixed(1)}%` }} />
        ))}
        <button
          type="button"
          aria-label={spot.says}
          aria-pressed={on}
          onClick={() => onOpen(on ? null : spot.ids[0]!)}
          className={`absolute bottom-full flex h-[44px] min-w-[44px] items-end justify-center whitespace-nowrap rounded-control ${FOCUS}`}
          style={{ left: `${spot.left.toFixed(1)}%`, transform: `translateX(-${spot.left.toFixed(1)}%)` }}
        >
          <span className={`rounded-full border border-series-1 bg-panel px-[8px] py-[4px] text-small font-semibold text-ink ${on ? 'ring-[3px] ring-blue' : ''}`}>{spot.words}</span>
        </button>
      </span>
    );
  });
}

/** The dividends on their own row under the chart, each on its ex-dividend day. As wide as the plot above it. */
export function DividendRail({ spots, open, onOpen }: Pressed) {
  if (spots.length === 0) return null;
  return (
    <div className="pr-[48px]">
      <div role="group" aria-label="Dividends" className="relative h-[44px]">
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-line" />
        {spots.map((spot) => {
          const on = isOpen(spot, open);
          return (
            <button key={spot.ids[0]} type="button" aria-label={spot.says} aria-pressed={on} onClick={() => onOpen(on ? null : spot.ids[0]!)} className={`absolute top-0 grid h-[44px] w-[44px] -translate-x-1/2 place-items-center rounded-full ${FOCUS}`} style={{ left: `${spot.left.toFixed(1)}%` }}>
              <DividendCoin on={on} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Under the chart: that there are none, or what did not load with a way to ask again. */
export function MarksNote({ none, unread }: Pick<ShareMarks, 'none' | 'unread'>) {
  if (unread.length > 0) {
    return (
      <div role="status" className="text-sub text-ink-2">
        <Sentences plain headline={unread[0]!} lines={unread.slice(1)} />
        <TryAgain small />
      </div>
    );
  }
  return none ? <p className="text-small text-ink-2">{none}</p> : null;
}

/** So many shares as squares. Both sides of a split cover the same area, because the total value is the same. */
function Squares({ count, className }: { count: number; className: string }) {
  if (count === 0) return null;
  const side = 34 / Math.sqrt(count);
  return (
    <span aria-hidden className="grid shrink-0 gap-[2px]" style={{ gridTemplateColumns: `repeat(${Math.ceil(Math.sqrt(count))}, ${side.toFixed(1)}px)` }}>
      {Array.from({ length: count }, (_, at) => <span key={at} data-square className={`rounded-[3px] ${className}`} style={{ height: `${side.toFixed(1)}px` }} />)}
    </span>
  );
}

/** What a split or a dividend opens (mockups/company-page-dots-v3.html, frames 3 and 4). `others` share its mark. */
export function ShareMarkCard({ story, others }: { story: MarkStory; others: MarkStory[] }) {
  const mark = story.kind === 'split'
    ? <span aria-hidden className="grid h-[28px] w-[28px] shrink-0 place-items-center text-ink-2"><Split className="h-[20px] w-[20px]" /></span>
    : <DividendCoin on />;
  const under = others.map((other) => <PlainRow key={other.id} tall name={other.title} second={`Also under this mark · ${other.when}`} />);
  return (
    <MarkCard label={story.title} mark={mark} title={story.title} when={story.when} why={story.kind === 'dividend' ? 'Shares held before this day get it.' : undefined} foot={story.foot} rows={under.length > 0 ? under : undefined}>
      {story.kind === 'split' ? (
        <>
          <div className="mt-[12px] flex flex-wrap items-center gap-[8px] text-sub font-semibold text-ink">
            <Squares count={story.before.squares} className="bg-series-1" />
            {story.before.words}
            <ArrowRight aria-hidden className="h-[16px] w-[16px] text-ink-3" />
            <Squares count={story.after.squares} className="bg-series-1" />
            {story.after.words}
          </div>
          {story.rows.length > 0 ? <ul className="mt-[8px] border-t border-line">{story.rows.map((row) => <PlainRow key={row.name} tall {...row} />)}</ul> : null}
        </>
      ) : (
        <>
          <DaysTable caption={`Closes around ${story.days.find(({ marked }) => marked)?.name ?? 'the day'}`} unit={story.unit} days={story.days} />
          <ul className="border-t border-line"><PlainRow tall name="Dividends in the past year" second={story.total} /></ul>
        </>
      )}
    </MarkCard>
  );
}
