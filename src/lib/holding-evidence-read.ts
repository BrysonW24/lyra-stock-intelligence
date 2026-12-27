import 'server-only';
import { getInsiderFilingsKept } from '@/lib/emerging-winner/insider-filings';
import type { EvidenceRead } from '@/lib/holding-evidence';
import { contractFacts, insiderFacts, quarterFacts, trendFacts, yearFacts } from '@/lib/holding-evidence-facts';
import { readNewContracts } from '@/lib/ingestion/new-contracts';
import { readDailyCloses } from '@/lib/market/daily-closes';
import { secTicker } from '@/lib/sec/identity';
import { readQuarters, readSecCompany } from '@/lib/sec/read';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** The week's largest contracts: enough for any company big enough to be held. */
const CONTRACTS = 50;

/**
 * What Lyra holds on one company, for and against it, for the evidence under a check-in. Only the ticker is ever asked
 * about. A source that fails is named in `notRead`; null when every one of them failed, which is never "no evidence".
 */
export async function readEvidence(symbol: string, now: Date = new Date()): Promise<EvidenceRead | null> {
  const us = secTicker(symbol) !== null;
  // One after the other: both come from the same file at the SEC, and the first keeps it for the second.
  const accounts = async () => {
    const quarters = await readQuarters(symbol, { nowMs: now.getTime() }).catch(() => ({ quarters: null, answered: false }));
    const year = await readSecCompany(symbol, { nowMs: now.getTime() }).catch(() => null);
    return { quarters, year };
  };
  const contracts = async () => {
    const db = await createSupabaseServerClient();
    return db ? readNewContracts(db, now, CONTRACTS) : null;
  };
  const [filed, insiders, awards, line] = await Promise.all([
    us ? accounts() : null,
    us ? getInsiderFilingsKept(symbol).catch(() => null) : null,
    us ? contracts().catch(() => null) : null,
    readDailyCloses(symbol, '1y').catch(() => null),
  ]);
  const accountsRead = Boolean(filed && (filed.quarters.quarters || filed.quarters.answered || (filed.year && filed.year.state !== 'failed')));
  const insidersRead = insiders !== null && insiders.status !== 'unavailable';
  const notRead = [
    ...(us && !accountsRead ? ['company accounts'] : []),
    ...(us && !insidersRead ? ['insider trades'] : []),
    ...(us && awards?.status !== 'ok' ? ['government contracts'] : []),
    ...(line ? [] : ['the price']),
  ];
  if (!line && !accountsRead && !insidersRead && awards?.status !== 'ok') return null;
  return {
    facts: [
      ...quarterFacts(filed?.quarters.quarters ?? null, now),
      ...contractFacts(awards, symbol, now),
      ...yearFacts(filed?.year ?? null, now),
      ...insiderFacts(insiders, now),
      ...trendFacts(line, now),
    ],
    notRead,
    usFilings: us,
    at: now.toISOString(),
  };
}
