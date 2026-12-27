import { HeadlineFigure } from '@/components/ScreenKit';
import { ChartKeys, SplitBar } from '@/components/ScreenKitCharts';
import { KIND_SLOT, dayOf } from '@/components/wire/words';
import type { FeedItem, FeedKind } from '@/lib/feed';
import { dayLabel } from '@/lib/local-day';

const KINDS: ReadonlyArray<{ kind: FeedKind; name: string }> = [
  { kind: 'signal', name: 'Signals' },
  { kind: 'news', name: 'News' },
  { kind: 'event', name: 'Events' },
];

/**
 * What is new today and of which kind (explore-wire-v3.html). It counts the rows under Today in the list below it, so
 * the two never disagree, and the switch and the chips leave it alone. A kind that could not be read has no count.
 * On the demo tour nothing is new: it counts the examples on the page, and says so.
 */
export function TodayCard({ items, names, unread, todayIso, zone }: { items: FeedItem[]; names: string[]; unread: FeedKind[]; todayIso: string; zone?: string }) {
  const examples = items.length > 0 && items.every((item) => item.sample);
  const counted = examples ? items : items.filter((item) => dayOf(item, zone) === todayIso);
  const kinds = KINDS.map(({ kind, name }) => ({ kind, name, count: counted.filter((item) => item.kind === kind).length }));
  const mine = counted.filter((item) => item.ticker && names.includes(item.ticker)).length;
  const newest = items.map((item) => dayOf(item, zone)).sort().at(-1);
  const count = (kind: FeedKind, of: number) => (of === 0 && unread.includes(kind) ? 'not read' : String(of));
  const note = counted.length > 0
    ? (examples || names.length === 0 ? undefined : `${mine || 'None'} on your names`)
    : newest ? `The newest is from ${dayLabel(newest)}` : unread.length > 0 ? undefined : 'Signal changes appear after the next scan';
  return (
    <section aria-label={examples ? 'Examples on this page' : 'New today'} className="terminal-panel space-y-[12px] rounded-panel p-[16px]">
      <HeadlineFigure
        label={examples ? 'Examples on this page' : `New today, ${dayLabel(todayIso)}`}
        // Nothing counted while a kind could not be read is not a quiet day.
        value={counted.length === 0 && unread.length > 0 ? '-' : String(counted.length)}
        note={note}
      />
      <div className="space-y-[8px]">
        <SplitBar
          label={kinds.map(({ kind, name, count: of }) => `${name} ${count(kind, of)}`).join(', ')}
          parts={counted.length > 0 ? kinds.map(({ kind, name, count: of }) => ({ name, share: of, tone: KIND_SLOT[kind] })) : [{ name: 'None', share: 1, tone: 'off' }]}
        />
        <ChartKeys label="By kind" keys={kinds.map(({ kind, name, count: of }) => ({ name, value: count(kind, of), slot: KIND_SLOT[kind] }))} />
      </div>
    </section>
  );
}
