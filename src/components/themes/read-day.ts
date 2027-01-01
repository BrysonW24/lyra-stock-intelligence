import { finishedCloses, previousSessionClose } from '@/components/radar/finished-closes';
import type { ClosesByName } from '@/components/smallcaps/day';
import { themesDay, usListed, type ThemesDay } from '@/components/themes/day';
import { cacheGet, cacheSet } from '@/lib/cache';
import { readDailyCloses } from '@/lib/market/daily-closes';
import { retiredAmong } from '@/lib/retired-symbols';

const KEY = 'themes:day:v3';
/** The figures change once a day, after the close. Kept this long, one reader's visit pays for the next ones. */
const KEEP_SECONDS = 30 * 60;
/** With many prices missing it is asked for again sooner. */
const KEEP_SHORT_SECONDS = 5 * 60;
const MOST = 0.9;
/** How many names are asked for at once, as the browser asks for a list of names. */
const GROUP = 30;
/** Do not start further groups or save a partial set after the page has stopped waiting. */
const WAIT_MS = 8_000;

type Read = typeof readDailyCloses;
type Snapshot = { membership: string; day: ThemesDay };
let pending: { membership: string; read: Read; waitMs: number; result: Promise<ThemesDay | null> } | undefined;

/**
 * Every theme's move and 30-day line, worked out on the server: it takes the closes of some 120 companies, which are too
 * many to send to a phone for eleven small lines. Null when no theme's prices could be read in time. Never throws, so a
 * page can pass it on unread and show the themes first.
 */
export function readThemesDay(companies: Record<string, readonly string[]>, read: Read = readDailyCloses, waitMs = WAIT_MS): Promise<ThemesDay | null> {
  // The membership is public research. Only identical lists can share a calculation or a saved result.
  const membership = JSON.stringify(companies);
  if (pending?.membership === membership && pending.read === read && pending.waitMs === waitMs) return pending.result;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      resolve(null);
    }, waitMs);
  });
  const result = Promise.race([workedOut(companies, read, membership, () => expired), late]).finally(() => {
    clearTimeout(timer);
    if (pending?.result === result) pending = undefined;
  });
  pending = { membership, read, waitMs, result };
  return result;
}

async function workedOut(companies: Record<string, readonly string[]>, read: Read, membership: string, expired: () => boolean): Promise<ThemesDay | null> {
  try {
    const kept = await cacheGet<Snapshot>(KEY);
    if (expired()) return null;
    if (kept?.membership === membership) return kept.day;
    const named = [...new Set(Object.values(companies).flatMap(usListed))];
    // A retired ticker may be another company's now, so its closes are never asked for.
    const retired = await retiredAmong(named);
    const asked = named.filter((symbol) => !retired.has(symbol));
    const closes: ClosesByName = {};
    for (let at = 0; at < asked.length; at += GROUP) {
      if (expired()) return null;
      const group = asked.slice(at, at + GROUP);
      const answers = await Promise.all(group.map((symbol) => read(symbol, '1y')));
      // Not one answer for a whole group: the source is away, and the other groups would only wait for it too.
      if (answers.every((answer) => !answer)) break;
      answers.forEach((answer, place) => {
        if (answer) closes[group[place]!] = finishedCloses(group[place]!, answer);
      });
    }
    if (expired()) return null;
    const day = themesDay(closes, companies);
    if (!day) return null;
    // An answered request may contain no final close, or no prior close to compare with.
    const measured = Object.values(closes).filter((series) => series.points.at(-1)?.date === day.day && previousSessionClose(series)).length;
    await cacheSet(KEY, { membership, day }, measured >= MOST * asked.length ? KEEP_SECONDS : KEEP_SHORT_SECONDS);
    return day;
  } catch {
    return null;
  }
}
