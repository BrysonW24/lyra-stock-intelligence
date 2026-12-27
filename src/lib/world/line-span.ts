/**
 * A line of recorded closes, and the periods a page can draw of it. Lyra's own record of a market or a material
 * goes back about six months, so the periods are a month, three months and all of it. A period the record does
 * not reach is not offered, so no switch promises days that are not there.
 */
export interface ClosesLine {
  /** Recorded trading days, oldest first, YYYY-MM-DD. */
  days: string[];
  /** The close on each of `days`. */
  closes: number[];
}

const PERIODS = [
  { value: '1M', days: 31 },
  { value: '3M', days: 92 },
] as const;
export type Period = (typeof PERIODS)[number]['value'] | 'Max';

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** The periods the record covers, and Max where it holds more than the longest of them. */
export function periodsOf({ days }: ClosesLine): Period[] {
  if (days.length < 2) return [];
  const span = daysBetween(days[0]!, days[days.length - 1]!);
  const covered = PERIODS.filter((period) => period.days <= span);
  const longest = covered[covered.length - 1]?.days ?? 0;
  return [...covered.map(({ value }): Period => value), ...(span > longest ? (['Max'] as const) : [])];
}

/** The part of a line inside a period, counted back from its own last day. A shorter record is handed back whole. */
export function inPeriod(line: ClosesLine, period: Period): ClosesLine {
  const reach = PERIODS.find(({ value }) => value === period)?.days;
  const last = line.days[line.days.length - 1];
  if (reach === undefined || last === undefined) return line;
  const from = line.days.findIndex((day) => daysBetween(day, last) <= reach);
  return { days: line.days.slice(from), closes: line.closes.slice(from) };
}

/** The change from a line's first close to its last, in percent. Null for a line with no two closes to compare. */
export function changeOverLine({ closes }: ClosesLine): number | null {
  const [first, last] = [closes[0], closes[closes.length - 1]];
  return closes.length > 1 && first !== undefined && last !== undefined && first > 0 ? (last / first - 1) * 100 : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayAndMonth = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/**
 * The days named along the foot of a line: its first, its middle and its last, as "24 Sep", "8 Nov", "23 Dec". Two
 * for a line of under ten days, where a middle one would crowd them. A line that runs into another year says the
 * year on its first day.
 */
export function footDaysOf({ days }: ClosesLine): string[] {
  if (days.length < 2) return [];
  const [first, last] = [days[0]!, days[days.length - 1]!];
  const start = first.slice(0, 4) === last.slice(0, 4) ? dayAndMonth(first) : `${dayAndMonth(first)} ${first.slice(0, 4)}`;
  if (days.length < 10) return [start, dayAndMonth(last)];
  return [start, dayAndMonth(days[Math.round((days.length - 1) / 2)]!), dayAndMonth(last)];
}
