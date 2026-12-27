/**
 * The browser's read of one company of the latest run, asked for by its ticker when a reader opens it beside the list.
 * The answer has to be from the run the list is of: with a newer one in, the figures would not match the row.
 */
import type { EmergingWinnerQueue, EmergingWinnerResult, EWAbout } from './types';

/** `about` is what the company does, in stored words: null where none are, 'unread' where they could not be read. */
export type NameAnswer = { status: 'read'; result: EmergingWinnerResult; about?: EWAbout | 'unread' | null } | { status: 'newer-run' | 'failed' };

const WAIT_MS = 12_000;
const kept = new Map<string, Promise<NameAnswer>>();

async function ask(symbol: string, runAt: string | null): Promise<NameAnswer> {
  const response = await fetch(`/api/emerging-winners?name=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(WAIT_MS) });
  if (!response.ok) return { status: 'failed' };
  const run = (await response.json()) as EmergingWinnerQueue & { about?: EWAbout | 'unread' | null };
  if (run.empty) return { status: 'failed' };
  if (run.generated_at !== runAt) return { status: 'newer-run' };
  const result = run.queue.find((company) => company.symbol === symbol);
  return result ? { status: 'read', result, about: run.about } : { status: 'failed' };
}

/** A name read once is kept while the page is open. Any other answer is not, so opening the name again asks again. */
export function requestEmergingName(symbol: string, runAt: string | null): Promise<NameAnswer> {
  const key = `${runAt}:${symbol}`;
  const hit = kept.get(key);
  if (hit) return hit;
  const answer = ask(symbol, runAt)
    .catch((): NameAnswer => ({ status: 'failed' }))
    .then((next) => {
      if (next.status !== 'read') kept.delete(key);
      return next;
    });
  kept.set(key, answer);
  return answer;
}
