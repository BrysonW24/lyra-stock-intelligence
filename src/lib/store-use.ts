/**
 * About how many of the shared store's requests are used this month. src/lib/cache.ts keeps the count, and /api/health
 * shows it, so a release or the nightly check can warn before the store stops answering.
 */
import { storeUseKey, upstashCommand } from '@/lib/cache';

/** The free plan's requests a month, as COSTS.md records it from the store's own price page on 26 Dec 2026. */
export const STORE_REQUESTS_A_MONTH = 500_000;

export interface StoreUse {
  /** YYYY-MM, in UTC. */
  month: string;
  /** An estimate: see countUse in cache.ts. */
  requests: number;
  limit: number;
}

/** Null when there is no shared store, no count yet this month, or it could not be read. Never throws. */
export async function readStoreUse(now: Date = new Date()): Promise<StoreUse | null> {
  try {
    const kept = await upstashCommand(['GET', storeUseKey(now)]);
    const requests = typeof kept === 'string' && /^\d+$/.test(kept) ? Number(kept) : null;
    return requests === null ? null : { month: now.toISOString().slice(0, 7), requests, limit: STORE_REQUESTS_A_MONTH };
  } catch {
    return null;
  }
}
