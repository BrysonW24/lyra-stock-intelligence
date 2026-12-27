import { ChartKeys, DatesLine, type DateDot } from '@/components/ScreenKitCharts';
import { ListCard, PlainRow } from '@/components/ScreenKit';
import { OpeningRow } from '@/components/ScreenKitForms';
import { briefingDayLabel, type Briefing } from '@/lib/briefing';
import { itemsWords } from './item-words';

const NIGHTS = 7;

/** The seven days that end on `last`, oldest first, as yyyy-mm-dd. */
export function weekTo(last: string): string[] {
  const end = Date.parse(`${last}T00:00:00Z`);
  if (!Number.isFinite(end)) return [];
  return Array.from({ length: NIGHTS }, (_, night) => new Date(end - (NIGHTS - 1 - night) * 86_400_000).toISOString().slice(0, 10));
}

/** "17 Dec", without the weekday, for the words under the line. */
const shortDay = (date: string) => briefingDayLabel(date).replace(/^\w+ /, '');

/**
 * Earlier editions, as explore-briefing-v3.html draws them: the week that ends on the newest one as a line of dots, a
 * dot opening its evening and a hollow one for an evening with none, then the one before as a row, with the older ones
 * under "Show older". `tonight` says the newest is this evening's. `missing` says a source did not answer, so an
 * evening with no dot may only be one that was not read.
 */
export function EditionWeek({ newest, earlier, tonight, missing, older, onOlder, onOpen }: {
  newest: Briefing;
  earlier: Briefing[];
  tonight: boolean;
  missing: boolean;
  /** "Show older" is open, kept by the page so it is still open when the reader comes back. */
  older: boolean;
  onOlder: () => void;
  onOpen: (date: string) => void;
}) {
  const [before, ...rest] = earlier;
  if (!before) return null;
  const held = new Map(earlier.map((briefing) => [briefing.date, briefing]));
  const week = weekTo(newest.date);
  const spot = (night: number) => night / (NIGHTS - 1);
  const dots: DateDot[] = week.map((date, night) => {
    const name = briefingDayLabel(date);
    const edition = held.get(date);
    if (edition) return { name, at: spot(night), slot: 'held', onOpen: () => onOpen(date), openLabel: `${name}, ${itemsWords(edition.items.length)}` };
    return { name, at: spot(night), slot: date === newest.date ? 'now' : 'none' };
  });
  const none = missing ? 'None read' : 'None';
  const row = (briefing: Briefing) => (
    <PlainRow key={briefing.date} tall chevron name={briefingDayLabel(briefing.date)} second={itemsWords(briefing.items.length)} onClick={() => onOpen(briefing.date)} />
  );
  return (
    <ListCard title="Earlier editions">
      <li className="border-b border-line pb-[8px]">
        {week.length > 0 ? (
          <>
            <DatesLine
              label={`The seven evenings to ${briefingDayLabel(newest.date)}: ${dots.filter((dot) => dot.slot !== 'none').length} with an edition`}
              dots={dots}
              ticks={[0, 3, 6].map((night) => ({ text: shortDay(week[night]!), at: spot(night) }))}
            />
            <ChartKeys
              label="What the dots mean"
              keys={[
                { name: tonight ? 'Tonight' : 'Newest', slot: 'now' },
                ...(dots.some((dot) => dot.slot === 'held') ? [{ name: 'An edition', slot: 'held' } as const] : []),
                ...(dots.some((dot) => dot.slot === 'none') ? [{ name: none, slot: 'none' } as const] : []),
              ]}
            />
          </>
        ) : null}
      </li>
      {row(before)}
      {rest.length > 0 ? (
        <OpeningRow name="Show older" open={older} onOpen={onOlder}>
          <ul>{rest.map(row)}</ul>
        </OpeningRow>
      ) : null}
    </ListCard>
  );
}
