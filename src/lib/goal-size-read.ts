import 'server-only';
import { getUserConstraints } from '@/lib/ai/user-context';
import { getDashboardData } from '@/lib/data';
import type { SavedGoal } from '@/lib/goal-input';
import { goalNow } from '@/lib/goal-now';
import { readFallLimit } from '@/lib/goal-pictures-read';
import { readSavedGoal } from '@/lib/goal-saved';
import { goalSize, type GoalSize, type NoGoalSize, type PastFall } from '@/lib/goal-size';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { localDayIso } from '@/lib/local-day';
import { formatNumber } from '@/lib/format';
import type { SignalHistory } from '@/lib/outcomes';
import { bookTotals } from '@/lib/portfolio-totals';
import { readSignalHistory } from '@/lib/signal-history';
import { biggestFall, dayAndMonth } from '@/lib/trading/paper-risk';
import type { DashboardData } from '@/types/scanner';

/**
 * The fall to try. For a setup it is the worst 20 trading days of every past setup like it, the count How past signals
 * did shows. For any other name, or when that count was not read, it is the share's own biggest fall in the past year.
 * Null when neither was read.
 */
export function pastFall(history: SignalHistory | undefined, prices: DailyPriceSeries | null): PastFall | null {
  if (history?.state === 'counted' && history.measured > 1 && typeof history.worst === 'number' && history.worst <= -1) {
    return { pct: Math.round(-history.worst), source: `The worst of ${formatNumber(history.measured, 0)} setups like it, over 20 trading days.` };
  }
  const own = biggestFall(prices?.points ?? []);
  return own && own.pct >= 1 ? { pct: Math.round(own.pct), source: `Its own fall from ${dayAndMonth(own.top.date, own.bottom.date)} to ${dayAndMonth(own.bottom.date)}.` } : null;
}

/**
 * One share against the signed-in reader's saved goal, their cash and their two limits, read on their own session.
 * 'unread' when their cash or currency could not be read: the sums are then not made, and no figure stands in.
 */
export async function readGoalSize({ symbol, status, goal, data, prices, now = new Date() }: {
  symbol: string;
  /** What the scan calls it today, for the past setups like it. */
  status: string;
  goal: SavedGoal;
  data: Pick<DashboardData, 'portfolio' | 'fx'>;
  prices: DailyPriceSeries | null;
  now?: Date;
}): Promise<GoalSize | NoGoalSize | 'unread'> {
  const [money, fallLimit, history] = await Promise.all([getUserConstraints().catch(() => null), readFallLimit(), readSignalHistory([status])]);
  if (money?.unread) return 'unread';
  const base = money?.baseCurrency ?? null;
  // A goal cannot be saved without a currency, so one beside none means the settings were not read (goal-now.ts, `moneyUnread`).
  if (base === null) return 'unread';
  const cash = typeof money?.cashAvailable === 'number' ? money.cashAvailable : null;
  const fx = data.fx ?? null;
  const book = bookTotals(data.portfolio, base, cash ?? 0, fx);
  const name = symbol.toUpperCase();
  return goalSize({
    symbol: name,
    goal,
    now: goalNow(data.portfolio, money, fx),
    value: book.valued.reduce((sum, { holding, value }) => (holding.symbol.toUpperCase() === name ? sum + value : sum), 0),
    cash: book.currency === base ? cash : null,
    maxPositionPct: money?.maxPositionSizePct ?? null,
    fallLimit,
    fall: pastFall(history[status], prices),
    today: localDayIso(now),
  });
}

/** The same for Ask, which has only the name: with its own year of prices, as the stock page reads it. Null with no goal to check against. */
export async function readGoalFor(symbol: string, data: DashboardData, now: Date = new Date()): Promise<GoalSize | NoGoalSize | 'unread' | null> {
  if (data.mode !== 'supabase' || data.unavailable) return null;
  const saved = await readSavedGoal();
  if (saved.state === 'unread') return 'unread';
  const signal = data.signals.find((row) => row.symbol === symbol);
  if (saved.state !== 'saved' || !signal || signal.sample) return null;
  const read: { prices: DailyPriceSeries | null } = { prices: null };
  await getDashboardData({ symbol, receive: (series) => { read.prices = series; } }).catch(() => null);
  return readGoalSize({ symbol, status: String(signal.status), goal: saved.goal, data, prices: read.prices, now });
}
