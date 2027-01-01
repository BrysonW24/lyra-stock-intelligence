/** One contract's own USAspending record: what is committed, what it could reach and the payments it holds. */
import { cacheGet, cacheSet } from '@/lib/cache';
import { changesOf, type AwardChanges } from '@/lib/award-changes';
import { AWARD_ID, type AwardMoney } from '@/lib/award-money';

const RECORD_ENDPOINT = 'https://api.usaspending.gov/api/v2/awards/';
const CHANGES_ENDPOINT = 'https://api.usaspending.gov/api/v2/transactions/';
/** The most the source gives in one answer. A contract with more is not read in part. */
const MOST_CHANGES = 5_000;
/** As long as the lists keep a company's contracts, so the two are of one age. */
const KEEP_SECONDS = 6 * 60 * 60;
/** Under the page's own ten seconds, so a slow record is a failed read and not a page that gave up. */
const TIMEOUT_MS = 8_000;

const money = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** The record's figures. Null when the reply is not this contract's record. */
export function moneyOf(raw: unknown, id: string, readAt: string): AwardMoney | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || record.generated_unique_award_id !== id) return null;
  const committedUsd = money(record.total_obligation);
  const most = money(record.base_and_all_options);
  const changed = (record.period_of_performance as { last_modified_date?: unknown } | null | undefined)?.last_modified_date;
  const day = typeof changed === 'string' ? changed.slice(0, 10) : '';
  return {
    committedUsd,
    ceilingUsd: most !== null && most > 0 && most >= (committedUsd ?? 0) ? most : null,
    paidUsd: money(record.total_outlay),
    changedOn: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null,
    readAt,
  };
}

/** Kept six hours. Null when USAspending did not answer or answered with something else, and that is never kept. */
export async function readAwardMoney(id: string, fetchImpl: typeof fetch = fetch): Promise<AwardMoney | null> {
  if (!AWARD_ID.test(id)) return null;
  const key = `ingestion:award-money:v1:${id}`;
  const kept = await cacheGet<AwardMoney>(key);
  if (kept) return kept;
  try {
    const response = await fetchImpl(`${RECORD_ENDPOINT}${encodeURIComponent(id)}/`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return null;
    const read = moneyOf(await response.json(), id, new Date().toISOString());
    if (read) await cacheSet(key, read, KEEP_SECONDS);
    return read;
  } catch {
    return null;
  }
}

/**
 * Every change to one contract, with what its record says is committed, read together so the two can be held against each
 * other. Kept six hours. Null when either did not answer, or the list is empty or not whole, and that is never kept.
 */
export async function readAwardChanges(id: string, fetchImpl: typeof fetch = fetch): Promise<AwardChanges | null> {
  if (!AWARD_ID.test(id)) return null;
  const key = `ingestion:award-changes:v1:${id}`;
  const kept = await cacheGet<AwardChanges>(key);
  if (kept) return kept;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const [record, list] = await Promise.all([
      fetchImpl(`${RECORD_ENDPOINT}${encodeURIComponent(id)}/`, { signal }),
      fetchImpl(CHANGES_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ award_id: id, page: 1, limit: MOST_CHANGES, sort: 'action_date', order: 'asc' }),
        signal,
      }),
    ]);
    if (!record.ok || !list.ok) return null;
    const readAt = new Date().toISOString();
    const committedUsd = moneyOf(await record.json(), id, readAt)?.committedUsd ?? null;
    const answer = (await list.json()) as { results?: unknown; page_metadata?: { hasNext?: unknown } } | null;
    const changes = changesOf(answer?.results);
    if (committedUsd === null || !changes?.length || answer?.page_metadata?.hasNext !== false) return null;
    const read: AwardChanges = { changes, committedUsd, readAt };
    await cacheSet(key, read, KEEP_SECONDS);
    return read;
  } catch {
    return null;
  }
}
