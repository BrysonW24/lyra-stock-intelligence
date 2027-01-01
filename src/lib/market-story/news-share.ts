/**
 * What the news was about, as the card on /story draws it (theme-news-share-v3.html): each theme's share of a session's
 * stories beside its usual share. The counting is theme-share.ts's and the saved days theme-days.ts's; server-news-share.ts
 * puts them in this shape. Here are only the shape, the line at the top and the scale, so the card stays small.
 */

/** One theme's row, every figure as it is printed. */
export interface NewsShareRow {
  theme: string;
  label: string;
  /** Whole percent of the session's stories. */
  share: number;
  /** Whole percent, its average over the last 20 like sessions. Null when there is nothing to compare with. */
  usual: number | null;
  stories: number;
  /** The company more than half of the theme's stories name. Null for a single story, which is always about one. */
  mostlyOne: { name: string; stories: number } | null;
  /** The stories no theme fits. Listed, and never named in the line at the top. */
  unclassified?: true;
}

export interface NewsShare {
  /** The session counted, a New York trading day. */
  day: string;
  /** A day the market closed early. It is compared only with other early days, of which there are two or three a year. */
  early?: true;
  stories: number;
  rows: NewsShareRow[];
  /** Like sessions kept so far, of the 20 a usual share needs. */
  compared: number;
  /** Some of the day's news was not read. `unread` names the companies, when it is known which. */
  part?: { unread: string[] };
}

/** Sessions a usual share is the average of. */
export const USUAL_DAYS = 20;
/** How many points over its usual share a theme is before the top line names it. */
export const STANDS_OUT = 5;

/**
 * The line at the top, from the figures as they are printed. The theme furthest over its usual share, when that is 5 points
 * or more; "About the usual mix" when every row is nearer than that. Null with no usual share, and when the mix did change
 * but no theme is over, such as more stories that fit none: neither line would be true.
 */
export function newsShareLine(rows: readonly NewsShareRow[]): string | null {
  if (rows.length === 0 || rows.some((row) => row.usual === null)) return null;
  const over = (row: NewsShareRow) => row.share - (row.usual ?? 0);
  const [first] = rows.filter((row) => !row.unclassified && over(row) >= STANDS_OUT).sort((a, b) => over(b) - over(a));
  if (first) return `${first.label} had more of the news than usual`;
  return rows.every((row) => Math.abs(over(row)) < STANDS_OUT) ? 'About the usual mix' : null;
}

/** The end of every bar: the next round 10 above the largest share or usual share, the same for all rows. */
export function newsShareScale(rows: readonly NewsShareRow[]): number {
  const most = Math.max(0, ...rows.flatMap((row) => [row.share, row.usual ?? 0]));
  return Math.min(100, Math.floor(most / 10) * 10 + 10);
}

const NAMED = 3;
/** "Northwind and Harbour Foods", and past three names "Northwind, Harbour Foods, Solis and 9 more". */
export function namesInWords(names: readonly string[]): string {
  const shown = names.length > NAMED + 1 ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : [...names];
  const last = shown.pop() ?? '';
  return shown.length ? `${shown.join(', ')} and ${last}` : last;
}
