/**
 * What is new on a news page since the reader last opened it. Kept in this browser only, under the reader's own name
 * where several people share it: when the newest story they were shown was read by Lyra, never which stories they opened.
 *
 * A story counts as new by when Lyra read it, not by when it was published: one published before the last visit and
 * read after it was not there to be seen.
 */
export const NEWS_SEEN = 'lyra.news.seen';
export type NewsPage = 'wire' | 'intelligence';

export interface Look {
  /** Stories read after this are new. Null on a first visit, when nothing can be. */
  from: number | null;
  /** When the newest story shown so far was read. */
  read: number;
  /** When the page was last opened. */
  at: number;
}

/** Opened again within this long, it is still the same visit, so a reload does not take the marks away. */
export const SAME_VISIT_MS = 30 * 60_000;

/** The visit after opening the page on stories last read at `read`. */
export function lookAgain(kept: Look | null, read: number, now: number): Look {
  if (!kept) return { from: null, read, at: now };
  const newest = Math.max(kept.read, read);
  return now - kept.at < SAME_VISIT_MS ? { from: kept.from, read: newest, at: now } : { from: kept.read, read: newest, at: now };
}

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The kept visits, page by page. Anything that is not one is left out, so a damaged value is a first visit. */
export function keptLooks(raw: string | null): Partial<Record<NewsPage, Look>> {
  if (!raw) return {};
  try {
    const held = JSON.parse(raw) as Record<string, Partial<Look> | null> | null;
    const looks: Partial<Record<NewsPage, Look>> = {};
    for (const page of ['wire', 'intelligence'] as const) {
      const look = held?.[page];
      if (look && isTime(look.read) && isTime(look.at) && (look.from === null || isTime(look.from))) looks[page] = { from: look.from, read: look.read, at: look.at };
    }
    return looks;
  } catch {
    return {};
  }
}
