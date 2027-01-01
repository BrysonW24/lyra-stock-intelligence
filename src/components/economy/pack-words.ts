/** The Chart Pack in words: how many of its charts Lyra draws, and whose data the others are built on. */
import { isDrawn } from '@/lib/economy/chart-pack-figures';
import { CHART_PACK, type PackChart, type PackSection } from '@/lib/economy/chart-pack-map';

/** Totals for the whole pack, counted from the map so the page can never claim more than it draws. */
export function packTotals() {
  const charts = CHART_PACK.flatMap((section) => section.charts);
  return { total: charts.length, drawn: charts.filter(isDrawn).length };
}

export const drawnIn = (section: PackSection) => section.charts.filter(isDrawn).length;

/** Where a section opens in Lyra. */
export const sectionHref = (section: PackSection) => `/economy/chart-pack?section=${section.slug}`;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The section's name where room is short: a tile, or a row of the list. */
export const shortTitle = (section: PackSection) => section.short ?? section.title;

/** "Bloomberg", "Bloomberg and LSEG", "Bloomberg, KangaNews and Dealogic". */
const joined = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Free to use, so never the reason a chart cannot be drawn. */
const FREE: ReadonlySet<string> = new Set(['ABS', 'RBA']);

/**
 * Whose data charts are built on. For ones on private data only the private owners are named, as
 * economy-chart-pack-v3.html does ("Cotality"): the ABS and the RBA are cited beside them, and neither is in the way.
 */
export function dataFrom(charts: PackChart[]): string {
  const names = charts.flatMap((chart) => {
    const cited = chart.cited.split(';').map((name) => name.trim()).filter(Boolean);
    const owners = chart.private ? cited.filter((name) => !FREE.has(name)) : [];
    return owners.length ? owners : cited;
  });
  return joined([...new Set(names)]);
}
