import { buildScoreHistory } from '@/lib/live-signals';
import { upTheList, type UpTheList } from '@/lib/market/up-the-list';
import { retiredAmong } from '@/lib/retired-symbols';
import type { SignalRow } from '@/types/scanner';

/** Five closes fit in this many calendar days with two market holidays among them. */
const DAYS = 14;

/**
 * Rank names with scores at all five closes. The current list can include names with shorter histories,
 * so the same score can have a different rank. Those prices were read moments ago to score the list and are kept ten minutes, so this asks for
 * nothing new and stores nothing. A row still showing the hourly scan has no daily score: it counts as left out.
 * So does a name in `eligible` with no row at all, which the scan lists but has not read lately. A company that has left the
 * market has no score to miss, so it is not counted at all.
 */
export async function readUpTheList(signals: readonly SignalRow[], eligible: readonly string[] = []): Promise<UpTheList | null> {
  const gone = await retiredAmong([...signals.map(({ symbol }) => symbol), ...eligible]);
  const live = signals.filter(({ symbol }) => !gone.has(symbol));
  const scores = await Promise.all(
    live.map(async ({ symbol, scoredOn }) => ({ symbol, days: scoredOn === 'daily' ? await buildScoreHistory(symbol, DAYS).catch(() => []) : [] })),
  );
  const rows = new Set(signals.map(({ symbol }) => symbol));
  return upTheList([...scores, ...[...new Set(eligible)].filter((symbol) => !rows.has(symbol) && !gone.has(symbol)).map((symbol) => ({ symbol, days: [] }))]);
}
