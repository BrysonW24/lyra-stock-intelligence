/**
 * The browser's read of /api/holdings/evidence: what Lyra holds on one company, for and against it. It sends the ticker
 * and nothing else, in a POST body and without the reader's session: not their confidence, and not their reason.
 */
import type { EvidenceRead } from '@/lib/holding-evidence';

/** Long enough to change an answer and look again without asking twice. */
const KEEP_MS = 10 * 60_000;
const kept = new Map<string, { at: number; read: Promise<EvidenceRead | null> }>();

async function post(symbol: string): Promise<EvidenceRead | null> {
  const response = await fetch('/api/holdings/evidence', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbols: [symbol] }),
  });
  const body = (await response.json()) as Partial<EvidenceRead> & { ok?: boolean };
  if (!response.ok || !body.ok || !Array.isArray(body.facts)) return null;
  return { facts: body.facts, subjects: body.subjects ?? [], notRead: body.notRead ?? [], usFilings: body.usFilings !== false, at: body.at ?? new Date().toISOString() };
}

/** Null when it could not be read. That is not kept, so the next ask is a new read. */
export function requestEvidence(symbol: string): Promise<EvidenceRead | null> {
  const hit = kept.get(symbol);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.read;
  const read = post(symbol)
    .catch(() => null)
    .then((answer) => {
      if (!answer) kept.delete(symbol);
      return answer;
    });
  kept.set(symbol, { at: Date.now(), read });
  return read;
}
