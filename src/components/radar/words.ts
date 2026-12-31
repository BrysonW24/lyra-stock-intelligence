import { isStoredRead } from '@/lib/bar-basis';
import { dateWords } from '@/lib/date-words';
import { dayMove } from '@/lib/day-move';
import { formatSignedPercent } from '@/lib/format';
import { besideAName, moveSession, moveWithDay } from '@/lib/home-words';
import { dayLabel, localDayIso, sessionDayWords } from '@/lib/local-day';
import { listingOf } from '@/lib/price-as-of';
import { isKnown } from '@/lib/score-words';
import { figuresShown, type TickerPageMode } from '@/lib/ticker-screen';
import type { SignalRow } from '@/types/scanner';

/** "9:05am, 13 Dec" in the given zone. */
export function scannedWords(iso: string, timeZone: string): string {
  const at = dateWords(new Date(iso), timeZone);
  return at ? `${at.clock.replace(' ', '')}, ${at.day} ${at.month}` : '';
}

/**
 * What the count at the top is of. A daily score belongs to a close, however late its prices were read, so the
 * label names that close; when the names closed on different days no one day is claimed. A stored scan's rows
 * know only when they were scanned.
 */
export function scoredLabel(signals: readonly SignalRow[], readToday: boolean): string {
  const real = signals.filter((signal) => !signal.sample);
  if (!allDaily(real)) return readToday ? 'Scanned today' : 'Last scan';
  const days = new Set(real.map((signal) => signal.scoredDay));
  const [day] = [...days];
  return days.size === 1 && day ? `Scored at the ${dayLabel(day)} close` : "Scored at each name's last close";
}

/** Every real row was scored from daily closes and knows which one, so its time is when prices were read, not a scan's. */
export const allDaily = (signals: readonly SignalRow[]): boolean => {
  const real = signals.filter((signal) => !signal.sample);
  return real.length > 0 && real.every((signal) => signal.scoredOn === 'daily' && Boolean(signal.scoredDay));
};

/**
 * How the list is ordered, a sentence to a line: which score, where the list is by score, and what settles a tie.
 * A row whose daily prices were not read keeps the hourly scan's score, so a list with both says how many.
 */
export function orderWords(signals: readonly SignalRow[], sort: string, solo: boolean, sizes: { unread?: boolean; penny?: boolean } = {}): string[] {
  if (sizes.unread && (sort === 'size' || sort === 'mine')) {
    // A US share's price is on the row itself. An ASX one also needs the exchange rate, which comes with the sizes.
    if (sort === 'mine' && sizes.penny) return ['Company sizes could not be read.', 'US shares under US$5 are still first.', 'Each group goes by the score, then A to Z.'];
    return ['Company sizes could not be read, so this is by the score, then A to Z.'];
  }
  // Both size orders settle a tie on the score before the ticker, and every name with no known size is level.
  if (sort === 'size') return ['Names level on size, or with no size on file, go by the score, then A to Z.'];
  if (sort === 'mine') return ['Your sizes first, then the rest, then names with no size on file.', 'Each group goes by the score, then A to Z.'];
  const byScore = sort === 'score';
  const ties = byScore ? 'Names level on the score go A to Z.' : 'Names that are level go A to Z.';
  const real = signals.filter((signal) => !signal.sample && isKnown(signal.score));
  if (!byScore || real.length === 0) return [ties];
  const hourly = real.filter((signal) => isStoredRead(signal, solo)).length;
  if (hourly === real.length) return ['Ordered by the score from the hourly scan.', ties];
  return [
    'Ordered by the score from daily closes.',
    ...(hourly ? [`${hourly} of ${real.length} ${hourly === 1 ? 'uses' : 'use'} the hourly scan’s score instead.`] : []),
    ties,
  ];
}

/** A day's move that was not read. Never drawn as +0.0%: a missing figure is not a flat day. */
export const MOVE_NOT_READ = 'Move not read';

/** Shared by a name and the story bar containing it. An unfinished prior day is no longer today. */
export function moveReadingDay(signal: SignalRow, now: Date = new Date()) {
  const session = moveSession(signal);
  if (!session) return null;
  const current = session.open && session.day === localDayIso(now, listingOf(signal.symbol).zone);
  return { day: session.day, when: current ? 'today' : `on ${sessionDayWords(session.day, now)}` };
}

/**
 * The second figure of a row on Today's scan: the day's move and its day, short enough to sit under the
 * price on a 320px phone ("+1.2% today" while the session is open, "-0.4% Fri" once it has closed). The
 * day is read from the row's own session, never from the clock. An example's move carries no day, and a
 * row whose figures are not shown (an example beside real rows) has no move at all: null.
 */
export function rowMove(signal: SignalRow, mode: TickerPageMode): { text: string; tone: 'up' | 'down' | 'flat' } | null {
  if (!figuresShown(signal, mode)) return null;
  const toned = (pct: number) => ({ percent: formatSignedPercent(pct), tone: pct > 0 ? 'up' as const : pct < 0 ? 'down' as const : 'flat' as const });
  // An example's move is made up: it is shown only where examples are the whole list, and belongs to no day.
  if (signal.sample) {
    if (!Number.isFinite(signal.priceChange1d)) return { text: MOVE_NOT_READ, tone: 'flat' };
    const { percent, tone } = toned(signal.priceChange1d);
    return { text: percent, tone };
  }
  // The one rule every screen reads a day's move by (lib/day-move): a move that was not read is not known, never 0.
  const read = dayMove(signal.symbol, { signal });
  // A missing move still leaves a price to date. Keep its day on a separate line on narrow rows.
  const when = moveReadingDay(signal)?.when ?? null;
  if (!read) {
    const day = when ? besideAName(`Price ${when}`) : 'Price day unknown';
    return { text: `${MOVE_NOT_READ}\n${day}`, tone: 'flat' };
  }
  const { percent, tone } = toned(read.pct);
  const placed = moveWithDay(percent, when);
  return { text: besideAName(placed.text), tone: placed.known ? tone : 'flat' };
}
