import type { GovAward } from '@/lib/gov-awards';

/** The record path identifies the award. The USAspending front page never does. */
function record(award: GovAward): string | undefined {
  return /^https:\/\/www\.usaspending\.gov\/award\/([^/?#]+)/.exec(award.source.url)?.[1];
}

/**
 * One row per federal contract, also for earlier saved reads. Without a record link use
 * the recipient-scoped award id. A linked row can fill in a missing link only if unique.
 * Neither the start date nor the time Lyra read the row orders revisions.
 */
export function distinctAwards(awards: readonly GovAward[], { positiveOnly = false }: { positiveOnly?: boolean } = {}): GovAward[] {
  const links = new Map<string, Set<string>>();
  for (const award of awards) {
    const key = record(award);
    if (!key) continue;
    const records = links.get(award.id) ?? new Set<string>();
    records.add(key);
    links.set(award.id, records);
  }
  // The search retains only positive awards, but a zero revision of one still disputes its value.
  const positive = positiveOnly ? new Set<string>() : null;
  const unique = new Map<string, GovAward>();
  for (const award of awards) {
    const records = links.get(award.id);
    const linked = record(award);
    const reliable = award.id && !award.id.endsWith('-unknown');
    const path = linked ?? (reliable && records?.size === 1 ? [...records][0] : undefined);
    const key = path ? 'record:' + path : 'id:' + award.id;
    if (!path && (!reliable || records)) {
      // No stable identity, or an unlinked row matching several separate contracts.
      const id = award.id + ':unmatched:' + unique.size;
      if ((award.amountUsd ?? 0) > 0) positive?.add(id);
      unique.set(id, { ...award, id, amount: 'Unverified record', amountUsd: null, amountIssue: 'unverified' });
      continue;
    }
    // Two distinct provider records can have the same short id. Each must open its own detail.
    const row = records && records.size > 1 ? { ...award, id: award.id + ':' + path } : award;
    if ((award.amountUsd ?? 0) > 0) positive?.add(key);
    const previous = unique.get(key);
    if (!previous) {
      unique.set(key, row);
      continue;
    }
    const sameAmount = previous.amountUsd === undefined && row.amountUsd === undefined
      ? previous.amount === row.amount
      : previous.amountUsd === row.amountUsd;
    const best = !record(previous) && linked ? row : previous;
    unique.set(key, {
      ...best,
      date: previous.date === row.date ? row.date : '1970-01-01',
      ...(!sameAmount || previous.amountIssue || row.amountIssue
        ? { amount: 'Conflicting amounts', amountUsd: null, amountIssue: 'conflict' as const }
        : {}),
    });
  }
  return positive ? [...unique].flatMap(([key, row]) => positive.has(key) ? [row] : []) : [...unique.values()];
}
