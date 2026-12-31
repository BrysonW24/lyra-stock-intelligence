import { ChartKeys, DatesLine } from '@/components/ScreenKitCharts';
import { localDayIso, noYear, writtenDay } from '@/lib/local-day';
import type { StoredTableSpec } from '@/lib/stored-tables';
import { momentWords } from './stored-items';

/** One table's newest day, or why it has none. */
export type Freshness = { spec: StoredTableSpec; day: string; unavailable: boolean };

/** The colour each table keeps, as explore-data-v3.html gives them. */
const SLOT: Record<StoredTableSpec['table'], number> = { market_events: 0, event_risks: 1, fundamental_snapshots: 2, valuation_metrics: 3 };
const DAY = 86_400_000;
/** The line is two weeks to the day it was read, and longer only to reach a table older than that. */
const DAYS = 14;
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);

/**
 * How fresh each table is, as explore-data-v3.html opens the page: one line of days with a dot for the newest row of
 * each table, then which is which. A table with no day has no dot, and its key says why. Without a time read, the line
 * ends on the newest day of all.
 */
export function FreshTables({ tables, readAt, zone }: { tables: Freshness[]; readAt?: string; zone?: string | null }) {
  const dated = tables.filter(({ day }) => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort((a, b) => a.day.localeCompare(b.day));
  const none = tables.filter((table) => !dated.includes(table));
  // A market ahead of the reader's own day can have stored a day they have not reached.
  const end = [readAt ? localDayIso(new Date(readAt), zone) : '', dated.at(-1)?.day ?? ''].sort().at(-1)!;
  const start = end ? iso(Math.min(Date.parse(end) - DAYS * DAY, Date.parse(dated[0]?.day ?? end) - DAY)) : '';
  const at = (day: string) => (Date.parse(day) - Date.parse(start)) / (Date.parse(end) - Date.parse(start));
  const keys = [
    ...dated.map(({ spec, day }) => ({ name: spec.title, value: noYear(day), slot: SLOT[spec.table] })),
    ...none.map(({ spec, unavailable }) => ({ name: spec.title, value: unavailable ? 'Not read' : 'None yet', slot: SLOT[spec.table] })),
  ];
  return (
    <section aria-label="The newest row in each table" className="terminal-panel min-w-0 rounded-panel p-[16px]">
      <h2 className="text-body font-[650] text-ink">The newest row in each table</h2>
      {readAt ? <p className="text-xs text-ink-3">Read {momentWords(readAt, zone)}</p> : null}
      {dated.length ? (
        <DatesLine
          label={`The newest row in each table: ${dated.map(({ spec, day }) => `${spec.title} ${noYear(day)}`).join(', ')}`}
          dots={dated.map(({ spec, day }) => ({ name: spec.title, at: at(day), slot: SLOT[spec.table] }))}
          ticks={[
            { text: start.slice(0, 4) === end.slice(0, 4) ? noYear(start) : writtenDay(start), at: 0 },
            { text: noYear(end), at: 1 },
          ]}
        />
      ) : null}
      <div className="mt-[8px]"><ChartKeys label="The day of each table's newest row" keys={keys} /></div>
    </section>
  );
}
