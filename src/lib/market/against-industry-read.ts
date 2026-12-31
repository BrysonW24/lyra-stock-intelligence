import { readIndustries } from '@/lib/ingestion/size-rank';
import { MIN_PEERS, type FactsDb } from '@/lib/ingestion/company-facts';
import { recentCloses, type DatedClose } from '@/lib/live-signals';
import { lastFinishedSession } from '@/lib/price-as-of';
import { retiredAmong } from '@/lib/retired-symbols';
import type { SignalRow, TickerSetting } from '@/types/scanner';
import { againstIndustry, closesByDay, industryGroup, type ClosesByDay, type IndustryView } from './against-industry';
import { breadth } from './moves';

export type IndustryAnswer =
  /** SEC names no industry for an ASX company, so there is nothing to compare it with. */
  | { state: 'asx' }
  /** Lyra holds no industry from SEC for this name. */
  | { state: 'none' }
  | { state: 'failed' }
  | { state: 'few'; industry: string; others: number }
  /** `latest`: the comparison ends on the last session that has finished, so it may be called the last close. */
  | { state: 'ready'; industry: string; latest: boolean; views: IndustryView[] };

/** A year, and a week for a year that starts on days nothing traded. */
const YEAR_DAYS = 373;
/** The last close and the one before fit in this many days with holidays among them. */
const FEW_DAYS = 14;
/** How many names' prices are asked for at once, as the scan's own read does. */
const AT_ONCE = 8;

async function readCloses(symbols: string[], days: number, nowMs: number, askAgain: boolean): Promise<Map<string, DatedClose[]>> {
  const read = new Map<string, DatedClose[]>();
  for (let at = 0; at < symbols.length; at += AT_ONCE) {
    const some = symbols.slice(at, at + AT_ONCE);
    const answers = await Promise.all(some.map((symbol) => recentCloses(symbol, days, nowMs, { asRead: true, askAgain }).catch(() => null)));
    some.forEach((symbol, index) => {
      const answer = answers[index];
      if (answer) read.set(symbol, answer);
    });
  }
  return read;
}
/** The scan's names without a company that has left the market: it has no price to miss, so it is not one of the others. */
export async function stillListed(tickers: readonly TickerSetting[], signals: readonly SignalRow[]) {
  const gone = await retiredAmong([...tickers, ...signals].map(({ symbol }) => symbol));
  const here = ({ symbol }: { symbol: string }) => !gone.has(symbol.toUpperCase());
  return { tickers: tickers.filter(here), signals: signals.filter(here) };
}
const byDay = (closes: Map<string, DatedClose[]>): Map<string, ClosesByDay> => new Map([...closes].map(([symbol, days]) => [symbol, closesByDay(days)]));

/**
 * One stock against its industry, for its card and its own page. The closes are the daily ones Lyra scores from, so most are
 * already in the ten-minute cache; one that has outlived it is asked for again. Nothing is stored. It never throws.
 */
export async function readAgainstIndustry(db: FactsDb | null, symbol: string, tickers: readonly TickerSetting[], signals: readonly SignalRow[], now = new Date()): Promise<IndustryAnswer> {
  if (symbol.endsWith('.AX')) return { state: 'asx' };
  const industries = db ? await readIndustries(db).catch(() => null) : null;
  if (!industries) return { state: 'failed' };
  const listed = await stillListed(tickers, signals);
  const group = industryGroup(symbol, listed.tickers, listed.signals, industries, now);
  if (!group) return { state: 'none' };
  const { industry, peers } = group;
  if (peers.length < MIN_PEERS) return { state: 'few', industry, others: peers.length };
  const closes = await readCloses([symbol, ...peers.flat()], YEAR_DAYS, now.getTime(), true);
  const mine = closes.get(symbol);
  const views = mine ? againstIndustry(mine, peers, byDay(closes)) : null;
  const last = views?.[0];
  if (!views || !last) return { state: 'failed' };
  // Under five because prices did not come back is a read that failed, not a small industry.
  if (last.middle === null) return last.leftOut.some(({ day }) => day === null) ? { state: 'failed' } : { state: 'few', industry, others: last.others.length };
  return { state: 'ready', industry, latest: last.to === lastFinishedSession(symbol, now), views };
}

/** What Radar's opened name says about its industry, by symbol. A name with no fair comparison is not in it. */
export type IndustryMoves = Record<string, { ahead: number; rose: number; of: number; day: string; latest: boolean }>;

/**
 * Every scanned name's last move against its industry, for the row in an opened name on Radar. The closes are the ones the
 * scan was scored from a moment ago, so it asks for nothing new, and it never asks again: the row says which day it is from.
 * It never throws.
 */
export async function readIndustryMoves(db: FactsDb | null, tickers: readonly TickerSetting[], signals: readonly SignalRow[], now = new Date()): Promise<IndustryMoves> {
  const industries = db ? await readIndustries(db).catch(() => null) : null;
  if (!industries) return {};
  const listed = await stillListed(tickers, signals);
  const groups = listed.signals.filter((signal) => !signal.sample).flatMap(({ symbol }) => {
    const group = industryGroup(symbol, listed.tickers, listed.signals, industries, now);
    return group && group.peers.length >= MIN_PEERS ? [{ symbol, peers: group.peers }] : [];
  });
  const closes = await readCloses([...new Set(groups.flatMap(({ symbol, peers }) => [symbol, ...peers.flat()]))], FEW_DAYS, now.getTime(), false);
  const days = byDay(closes);
  const moves: IndustryMoves = {};
  for (const { symbol, peers } of groups) {
    const mine = closes.get(symbol);
    const view = mine ? againstIndustry(mine, peers, days, ['close'])?.[0] : undefined;
    if (!view || view.ahead === null) continue;
    moves[symbol] = { ahead: view.ahead, rose: breadth(view.others).rose, of: view.others.length, day: view.to, latest: view.to === lastFinishedSession(symbol, now) };
  }
  return moves;
}
