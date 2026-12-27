/**
 * How the last setups the morning read named have done: from the first US close after the message that named them to
 * the latest one, beside the S&P 500 when all of them cover the same days. The first close after it, because a rise
 * before that is one no reader could have acted on.
 *
 * It needs nothing new saved: each read already records what it showed, and these are read back from there.
 */
import { SYDNEY } from '@/lib/notifications/briefing-mode';
import { cleanBars, type DailyBars } from '@/lib/world/compute';
import { bellRung } from './daily-read';

/** What a read records for each setup it named, and for the latest close these results ran to. */
export const setupKey = (symbol: string) => `setup/${symbol}`;
const toldKey = (session: string) => `did/${session}`;
const MARKET = '^GSPC';
const dayIn = (at: string, timeZone: string) => new Date(at).toLocaleDateString('en-CA', { timeZone });
const MOST = 3;

export interface LastThree {
  /** The last three named, newest message first, in the order each named them. Null for one with no price to measure by: it keeps its place, or a share that stopped trading would go missing. */
  shares: Array<{ symbol: string; change: number | null; /** The day in Sydney of the message that named it. */ shown: string }>;
  /** The S&P 500 over the same days, in percent. Null when the shares do not all cover the same ones. */
  market: number | null;
  /** Recorded with the message, so that the same result is told once. */
  key: string;
}
/** A read that was delivered, as the message record keeps it. */
interface Told {
  created_at?: string | null;
  payload?: { editionKeys?: string[] } | null;
}

/** `reads` newest first. Null when no share named has a close to measure to yet, or the market's own closes could not be read. */
export async function lastThree(reads: readonly Told[], ms: number, closes: (symbol: string) => Promise<DailyBars | null>, allowed: (symbol: string) => boolean = () => true): Promise<LastThree | null> {
  const named = reads.flatMap(({ created_at: at, payload }) =>
    at
      ? (payload?.editionKeys ?? [])
          .filter((key) => key.startsWith(setupKey('')))
          .map((key) => ({ symbol: key.slice(setupKey('').length), shown: dayIn(at, SYDNEY), after: dayIn(at, 'America/New_York') }))
          .filter(({ symbol }) => allowed(symbol))
      : [],
  );
  if (!named.length) return null;
  const byDay = async (symbol: string) => {
    const bars = await closes(symbol).catch(() => null);
    const read = bars && cleanBars(bars);
    return new Map<string, number>(read ? read.days.map((day, i) => [day, read.closes[i]!]) : []);
  };

  const market = await byDay(MARKET);
  // A day still trading has no close.
  const sessions = [...market.keys()].filter((session) => bellRung({ symbol: MARKET, session }, ms));
  const to = sessions.at(-1);
  if (!to || reads.some((read) => read.payload?.editionKeys?.includes(toldKey(to)))) return null;
  // A share named on two mornings is told once, from the later message that has something to measure.
  const last = named
    .flatMap((one) => {
      const from = sessions.find((session) => session > one.after);
      return from && from < to ? [{ ...one, from }] : [];
    })
    .filter((one, i, all) => all.findIndex((other) => other.symbol === one.symbol) === i)
    .slice(0, MOST);
  if (!last.length) return null;

  const change = (prices: Map<string, number>, from: string) => {
    const [first, latest] = [prices.get(from), prices.get(to)];
    return first && latest ? 100 * (latest / first - 1) : null;
  };
  const shares = await Promise.all(last.map(async ({ symbol, shown, from }) => ({ symbol, shown, change: change(await byDay(symbol), from) })));
  const sameDays = new Set(last.map((one) => one.from)).size === 1;
  const measured = shares.some((share) => share.change !== null);
  return { shares, market: sameDays && measured ? change(market, last[0]!.from) : null, key: toldKey(to) };
}
