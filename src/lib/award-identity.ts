import type { GovAward } from '@/lib/gov-awards';

/** The record path identifies the award. The USAspending front page never does. */
function record(award: GovAward): string | undefined {
  return /^https:\/\/www\.usaspending\.gov\/award\/([^/?#]+)/.exec(award.source.url)?.[1];
}

/** Older USAspending reads used a slug of the form usa-<ticker>-<award> before adding a path. */
function shortId(award: GovAward, path: string | undefined): string {
  const { id, splitFromId, tickers } = award;
  if (!path || !id.endsWith(':' + path)) return id;
  const base = id.slice(0, -path.length - 1);
  if (splitFromId !== undefined) return splitFromId === base ? base : id;
  // Only recognise the pre-marker format produced by normaliseAward, never a bare colon suffix.
  const ticker = tickers[0]?.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  return ticker && base.startsWith('usa-' + ticker + '-') && /^usa-[a-z0-9-]+$/.test(base) ? base : id;
}

/**
 * One row per federal contract, also for earlier saved reads. Without a record link use
 * the recipient-scoped award id. A linked row can fill in a missing link only if unique.
 * Neither the start date nor the time Lyra read the row orders revisions.
 */
export function distinctAwards(awards: readonly GovAward[], { positiveOnly = false }: { positiveOnly?: boolean } = {}): GovAward[] {
  // A ticker-scoped ID can have a single known USAspending identity alongside older, unkeyed reads.
  // Never let a row from another provider borrow a federal record or contribute to this subtotal.
  const scopes = new Map<string, string | null>();
  const recipientKeys = new Map<string, string | null>();
  const inputs = awards.map((input) => {
    const award = input.tickers.length > 1 ? { ...input, tickers: [] } : input;
    const federal = award.source.domain === 'usaspending.gov' && award.source.url.startsWith('https://www.usaspending.gov/');
    const linked = federal ? record(award) : undefined;
    const base = shortId(input, linked);
    const providerKey = award.recipientAwardKey;
    if (federal && providerKey && award.amountIssue !== 'unverified') {
      if (linked) {
        const known = recipientKeys.get(linked);
        recipientKeys.set(linked, known === undefined || known === providerKey ? providerKey : null);
      }
      const prior = scopes.get(base);
      scopes.set(base, prior === undefined || prior === providerKey ? providerKey : null);
    }
    return { award, federal, linked, base };
  });
  const scopeOf = (base: string) => scopes.get(base) ? 'recipient:' + scopes.get(base) : 'local:' + base;
  const links = new Map<string, Set<string>>();
  const split = new Set<string>();
  const reserved = new Set(awards.map((award) => award.id));
  for (const { award, base, linked } of inputs) {
    if (!linked || award.amountIssue === 'unverified') continue;
    const scope = scopeOf(base);
    const records = links.get(scope) ?? new Set<string>();
    records.add(linked);
    links.set(scope, records);
    // A saved split still signals ambiguity if a cap omitted the other record.
    if (records.size > 1 || base !== award.id) split.add(scope);
  }
  // The search retains only positive awards, but a zero revision of one still disputes its value.
  const positive = positiveOnly ? new Set<string>() : null;
  const unique = new Map<string, GovAward>();
  for (const { award, base, linked, federal } of inputs) {
    if (award.amountIssue === 'unverified') {
      unique.set('unverified:' + award.id, award);
      continue;
    }
    const scope = scopeOf(base);
    const records = links.get(scope);
    const reliable = federal && base && !base.endsWith('-unknown') && scopes.get(base) !== null;
    const path = linked ?? (reliable && !split.has(scope) && records?.size === 1 ? [...records][0] : undefined);
    const key = path ? 'record:' + path : scope;
    if (!path && (!reliable || records)) {
      // No stable identity, or an unlinked row matching several separate contracts.
      let index = unique.size;
      let id = award.id + ':unmatched:' + index;
      while (reserved.has(id)) id = award.id + ':unmatched:' + ++index;
      reserved.add(id);
      if ((award.amountUsd ?? 0) > 0) positive?.add(id);
      unique.set(id, { ...award, id, tickers: federal ? award.tickers : [], amount: 'Unverified record', amountUsd: null, amountIssue: 'unverified' });
      continue;
    }
    // Two distinct provider records can have the same short id. Each must open its own detail.
    const row = split.has(scope) ? { ...award, id: base + ':' + path, splitFromId: base } : award;
    if ((award.amountUsd ?? 0) > 0) positive?.add(key);
    const previous = unique.get(key);
    if (!previous) {
      unique.set(key, row);
      continue;
    }
    const sameAmount = previous.amountUsd === undefined && row.amountUsd === undefined
      ? previous.amount === row.amount
      : previous.amountUsd === row.amountUsd;
    // Prefer a record link, then a stable detail id. Neither tells us which ticker won.
    const priorLink = record(previous);
    const preferAlias = linked && priorLink && row.id && (!previous.id || row.id < previous.id);
    const best = (!priorLink && linked) || preferAlias ? row : previous;
    const agreed = (!path || recipientKeys.get(path) !== null) &&
      previous.tickers.length === 1 && row.tickers.length === 1 && previous.tickers[0] === row.tickers[0];
    unique.set(key, {
      ...best,
      tickers: agreed ? best.tickers : [],
      date: previous.date === row.date ? row.date : '1970-01-01',
      ...(!sameAmount || previous.amountIssue || row.amountIssue
        ? { amount: 'Conflicting amounts', amountUsd: null, amountIssue: 'conflict' as const }
        : {}),
    });
  }
  return positive ? [...unique].flatMap(([key, row]) => positive.has(key) ? [row] : []) : [...unique.values()];
}
