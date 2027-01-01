/** The browser's read of /api/signals/history: one name's score at each close, asked for by ticker alone when its change is opened. */
import type { ScoreDay } from '@/lib/live-signals';

/** The server keeps the prices behind it this long. */
const KEEP_MS = 10 * 60_000;
const kept = new Map<string, { at: number; answer: Promise<ScoreDay[] | null> }>();

/** For tests: an answer is otherwise kept for ten minutes. */
export const forgetScoreHistory = () => kept.clear();

async function read(symbol: string): Promise<ScoreDay[] | null> {
  const response = await fetch('/api/signals/history', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbols: [symbol] }),
  });
  const { days } = response.ok ? ((await response.json()) as { days?: ScoreDay[] }) : { days: undefined };
  return days?.length ? days : null;
}

/** Oldest first. Null when it could not be read, and then it is not kept, so opening the change again asks again. */
export function requestScoreHistory(symbol: string): Promise<ScoreDay[] | null> {
  const hit = kept.get(symbol);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.answer;
  const answer = read(symbol)
    .catch(() => null)
    .then((days) => {
      if (!days) kept.delete(symbol);
      return days;
    });
  kept.set(symbol, { at: Date.now(), answer });
  return answer;
}
