/**
 * How a count of stories is written, wherever Lyra shows one. A file of its own because browser pieces use these words,
 * and the count itself (against-usual.ts) brings the themes' whole company list with it.
 */

/** The row mark shows only from this many times the usual, and at least this many stories. */
export const MARK_TIMES = 3;
export const MARK_STORIES = 5;

/** "9 stories", "1 story", "No stories". */
export const storiesWords = (count: number) => (count === 0 ? 'No stories' : count === 1 ? '1 story' : `${count} stories`);

/** What follows the count: "usually 3", "as usual", "usually none", "usually 2 or 3", "no usual yet". */
export function usualWords(count: number, usual: number | null): string {
  if (usual === null) return 'no usual yet';
  const [low, high] = [Math.floor(usual), Math.ceil(usual)];
  if (count >= low && count <= high) return 'as usual';
  if (usual === 0) return 'usually none';
  return low === high ? `usually ${usual}` : `usually ${low} or ${high}`;
}

/** "Thu 24 Dec", from a UTC day. */
export const dayWords = (day: string) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${day}T00:00:00Z`)).replace(',', '');

/** "24 Dec", for the foot of the chart. */
export const shortDayWords = (day: string) => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${day}T00:00:00Z`));

export const NEWS_IS_A_COUNT = 'A count, not good or bad news';
