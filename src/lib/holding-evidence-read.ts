import 'server-only';
import { getInsiderFilingsKept } from '@/lib/emerging-winner/insider-filings';
import type { EvidenceRead } from '@/lib/holding-evidence';
import { contractFacts, insiderFacts, insidersRead, quarterFacts, quarterSubjects, trendFacts, trendRead, yearFacts, yearSubjects } from '@/lib/holding-evidence-facts';
import { readNewContracts } from '@/lib/ingestion/new-contracts';
import { readDailyCloses } from '@/lib/market/daily-closes';
import { secTicker } from '@/lib/sec/identity';
import { readQuarters, readSecCompany } from '@/lib/sec/read';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** The week's largest contracts: enough for any company big enough to be held. */
const CONTRACTS = 50;

/**
 * What Lyra holds on one company, for and against it, for the evidence under a check-in. Only the ticker is ever asked
 * about. `subjects` are those it could speak to. A source that failed, or whose read is too old to use, is named in
 * `notRead`. Null when every one of them failed, which is never "no evidence".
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
  const accountsAnswered = Boolean(filed && (filed.quarters.quarters || filed.quarters.answered || (filed.year && filed.year.state !== 'failed')));
  const [quarter, year] = [quarterSubjects(filed?.quarters.quarters ?? null, now), yearSubjects(filed?.year ?? null)];
  const insidersKnown = insidersRead(insiders, now);
  const contractsRead = awards?.status === 'ok';
  if (!line && !accountsAnswered && !insidersKnown && !contractsRead) return null;
  const unreadAccounts = !quarter.length && !year.length ? ['company accounts'] : !quarter.length ? ['a recent quarterly report'] : !year.length ? ['the yearly report'] : [];
  const notRead = [
    ...(us ? unreadAccounts : []),
    ...(us && !insidersKnown ? ['insider trades'] : insidersKnown?.notRead ? ['some insider trades'] : []),
    ...(us && !contractsRead ? ['government contracts'] : []),
    ...(line ? [] : ['the price']),
  ];
  const facts = [
    ...quarterFacts(filed?.quarters.quarters ?? null, now),
    ...contractFacts(awards, symbol, now),
    ...yearFacts(filed?.year ?? null, now),
    ...insiderFacts(insiders, now),
    ...trendFacts(line, now),
  ];
  const subjects = [
    ...quarter,
    ...year,
    ...(insidersKnown ? ['insiders' as const] : []),
    ...(contractsRead ? ['contracts' as const] : []),
    ...(trendRead(line) ? ['trend' as const] : []),
  ];
  return {
    facts,
    // A subject with a fact was looked up, even where its newest figure could not be compared.
    subjects: [...new Set([...subjects, ...facts.map(({ subject }) => subject)])],
    notRead,
    usFilings: us,
    at: now.toISOString(),
  };
}
