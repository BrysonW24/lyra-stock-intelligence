import type { Closes, PriceFigure } from '@/components/radar/OpenedPrice';
import { formatSharePrice, formatSignedPercent } from '@/lib/format';
import { withWeekday, writtenDay } from '@/lib/local-day';

/** What the move is counted from, said once under an opened filing. Kept here so the server can read it too. */
export const COUNTED_FROM = "Since filed: from that day's close, or the next one";

/** "Thu 10 Dec", or "10 Dec 2025" once the newest close is from another year. */
const dayOf = (filed: string, newest: string) => (filed.slice(0, 4) === newest.slice(0, 4) ? withWeekday(filed) : writtenDay(filed));

/**
 * The figure over an opened filing's chart (explore-filings-v3.html, frame 1b): how far the price has moved from its
 * close on the day of the filing, or the next close where the market was shut, to its newest one. Those are the
 * chart's mark and the end of its line, so the figure and the picture always agree. While the closes are read, where
 * they cannot be, and with no close since, it is the day itself: a move is never made up.
 */
export function filedFigure({ filed, form }: { filed: string; form: string }, closes: Closes): PriceFigure {
  const points = closes.kind === 'read' ? closes.series.points : [];
  const newest = points.at(-1);
  if (closes.kind !== 'read' || !newest) return { label: 'Filed', value: withWeekday(filed), lines: [], note: `Form ${form}` };
  const note = `${formatSharePrice(newest.value, closes.series.currency)} at the close, ${withWeekday(newest.date)} · Form ${form}`;
  // Closes that start after the filing do not hold its day: a year is read, and a new listing has less.
  const from = points[0]!.date <= filed ? points.find((point) => point.date >= filed) : undefined;
  if (!from || from === newest) return { label: 'Filed', value: dayOf(filed, newest.date), lines: [], note };
  const move = (newest.value / from.value - 1) * 100;
  return {
    label: `Since it was filed, ${dayOf(filed, newest.date)}`,
    value: formatSignedPercent(move),
    tone: move > 0 ? 'up' : move < 0 ? 'down' : 'flat',
    lines: [],
    note,
  };
}
