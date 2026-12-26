/**
 * How the setups an earlier morning read named have done: from the first US close after that message to the latest
 * one, beside the S&P 500 over the same days. The first close after it, because that is the first one a reader could
 * have acted before. All of them are told, the falls too, or none is.
 *
 * It needs nothing new saved: each read already records what it showed, and these are read back from there.
 */
import { cleanBars, type DailyBars } from '@/lib/world/compute';
import { bellRung } from './daily-read';

/** What a read records for each setup it named, and for the latest close these results ran to. */
export const setupKey = (symbol: string) => `setup/${symbol}`;
const toldKey = (session: string) => `did/${session}`;
const MARKET = '^GSPC';
const newYorkDay = (at: string) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

export interface LastThree {
  /** In the order the message named them. */
  shares: Array<{ symbol: string; change: number }>;
  /** The S&P 500 over the same days, in percent. */
  market: number;
  /** Recorded with the message, so that the same result is told once. */
  key: string;
}
/** A read that was delivered, as the message record keeps it. */
interface Told {
  created_at?: string | null;
  payload?: { editionKeys?: string[] } | null;
}

/** `reads` newest first. Null when there is no close to measure to yet, or when any one of the prices could not be read. */
export async function lastThree(reads: readonly Told[], ms: number, closes: (symbol: string) => Promise<DailyBars | null>): Promise<LastThree | null> {
  const named = reads.flatMap((read) => {
    const symbols = (read.payload?.editionKeys ?? []).flatMap((key) => (key.startsWith(setupKey('')) ? [key.slice(setupKey('').length)] : []));
    return symbols.length && read.created_at ? [{ symbols, on: newYorkDay(read.created_at) }] : [];
  });
  if (!named.length) return null;
  const byDay = async (symbol: string) => {
    const bars = await closes(symbol);
    const read = bars && cleanBars(bars);
    return new Map<string, number>(read ? read.days.map((day, i) => [day, read.closes[i]!]) : []);
  };

  const market = await byDay(MARKET);
  // A day still trading has no close.
  const sessions = [...market.keys()].filter((session) => bellRung({ symbol: MARKET, session }, ms));
  const to = sessions.at(-1);
  if (!to || reads.some((read) => read.payload?.editionKeys?.includes(toldKey(to)))) return null;
  const measured = named.flatMap((read) => {
    const from = sessions.find((session) => session > read.on);
    return from && from < to ? [{ ...read, from }] : [];
  })[0];
  if (!measured) return null;

  const change = (prices: Map<string, number>) => {
    const [first, last] = [prices.get(measured.from), prices.get(to)];
    return first && last ? 100 * (last / first - 1) : null;
  };
  const shares = await Promise.all(measured.symbols.map(async (symbol) => ({ symbol, change: change(await byDay(symbol)) })));
  const over = change(market);
  if (over === null || shares.some((share) => share.change === null)) return null;
  return { shares: shares.map(({ symbol, change: moved }) => ({ symbol, change: moved! })), market: over, key: toldKey(to) };
}
