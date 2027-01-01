/**
 * A busy day's news that was read up to its limit, as home-news-cut-short-v3.html draws it. Lyra reads the newest first, so
 * what may be missing is the start of the day: a dashed gap with no number, because Lyra knows that it reached its limit and
 * not how many it missed, or if it missed any.
 */
import { ListCard, Tag } from '@/components/ScreenKit';
import type { NewsNote } from '@/lib/market-story/build-facts';
import { formatSessionDay } from '@/lib/market-story/zone';

/** A day read up to its limit, with both the day and the limit known. */
export type CutDay = NewsNote & { kind: 'cut'; at: string; limit: number };
export const isCutDay = (note: NewsNote): note is CutDay => note.kind === 'cut' && Boolean(note.at) && note.limit !== undefined;

/** Bars in the picture: it shows which end is missing, and a bar is not a count of headlines. */
const BARS = 25;

/** On Home, under the story: once, however many days were cut. */
export function NewsCutPicture({ limit }: { limit: number }) {
  return (
    <div data-news-cut className="mt-[8px] border-t border-line pt-[8px]">
      <div role="img" aria-label={`Lyra read the latest ${limit} headlines. There may be earlier ones that day.`} className="pt-[4px]">
        <div aria-hidden className="flex h-[16px] items-center gap-[4px]">
          <span data-gap className="h-[14px] w-[24%] shrink-0 rounded-l-full border border-r-0 border-dashed border-ink-3" />
          <span className="flex h-full min-w-0 flex-1 gap-[2px]">
            {Array.from({ length: BARS }, (_, i) => <i key={i} data-bar className="min-w-0 flex-1 rounded-[2px] bg-series-1" />)}
          </span>
        </div>
        <p aria-hidden className="mt-[8px] flex flex-wrap justify-between gap-x-[8px] text-small">
          <span className="text-ink-3">Maybe more</span>
          <span className="text-ink-2">{`Latest ${limit} headlines`}</span>
        </p>
      </div>
      <p className="mt-[4px] text-small text-ink-2">A busy day, so an earlier story can be missing.</p>
    </div>
  );
}

/**
 * One press down, on the full story: which days were cut. A day read whole is not sent to the page, so none is listed.
 * Two parts of the news can fall on one day of the reader's own, which is then listed once.
 */
export function NewsReadCard({ days, timeZone }: { days: CutDay[]; timeZone: string }) {
  const named = [...new Map(days.map((day) => [formatSessionDay(day.at, timeZone), day.limit]))];
  if (named.length === 0) return null;
  return (
    <ListCard
      title="How much news was read"
      foot={[
        `An earlier story on ${named.length === 1 ? named[0]![0] : 'these days'} can be missing.`,
        'Lyra also looked for earlier reports on companies it follows closely.',
      ]}
    >
      {named.map(([day, limit]) => (
        <li key={day} data-cut-day className="flex min-h-[52px] items-center gap-[12px] border-b border-line py-[8px] last:border-b-0">
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{day}</span>
            <span className="block text-small text-ink-3">{`Latest ${limit} headlines`}</span>
          </span>
          <span className="shrink-0"><Tag kind="caution">Cut short</Tag></span>
        </li>
      ))}
    </ListCard>
  );
}
