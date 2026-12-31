import { buildScoreHistory } from '@/lib/live-signals';
import { upTheList, type UpTheList } from '@/lib/market/up-the-list';
import type { SignalRow } from '@/types/scanner';

/** Five closes fit in this many calendar days with two market holidays among them. */
const DAYS = 14;

/**
 * Rank names with scores at all five closes. The current list can include names with shorter histories,
 * so the same score can have a different rank. Those prices were read moments ago to score the list and are kept ten minutes, so this asks for
 * nothing new and stores nothing. A row still showing the hourly scan has no daily score: it counts as left out.
 */
export async function readUpTheList(signals: readonly SignalRow[]): Promise<UpTheList | null> {
  const scores = await Promise.all(
    signals.map(async ({ symbol, scoredOn }) => ({ symbol, days: scoredOn === 'daily' ? await buildScoreHistory(symbol, DAYS).catch(() => []) : [] })),
  );
  return upTheList(scores);
}
