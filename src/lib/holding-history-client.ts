import type { HoldingHistory } from '@/lib/holding-history';

/** What a screen knows of an account's kept history. A read that failed is never "no changes". */
export type HistoryRead =
  | { state: 'loading' }
  | ({ state: 'ready' } & HoldingHistory)
  | { state: 'failed' }
  /** This device is the book, and the history is kept only in an account. */
  | { state: 'device' }
  | { state: 'signed-out' };

let asking: Promise<HistoryRead> | null = null;

async function ask(): Promise<HistoryRead> {
  try {
    const response = await fetch('/api/portfolio/history', { cache: 'no-store' });
    if (response.status === 401) return { state: 'signed-out' };
    const body = (await response.json()) as { ok?: boolean; demo?: boolean } & Partial<HoldingHistory>;
    if (body.demo) return { state: 'device' };
    return response.ok && body.ok && Array.isArray(body.changes) && Array.isArray(body.held)
      ? { state: 'ready', changes: body.changes, held: body.held }
      : { state: 'failed' };
  } catch {
    return { state: 'failed' };
  }
}

/** The signed-in reader's history. Rows that ask at the same moment share one read, and nothing is kept after it. */
export function readHistory(): Promise<HistoryRead> {
  asking ??= ask().finally(() => {
    asking = null;
  });
  return asking;
}
