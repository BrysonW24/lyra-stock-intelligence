import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { InsiderRole } from './insider-words';

const trade = z.object({
  date: z.string().date().nullable(),
  side: z.enum(['buy', 'sell']),
  shares: z.number().finite().positive(),
  price_usd: z.number().finite().positive(),
  value_usd: z.number().finite().positive(),
});
/** Who filed, as the form ticks it: an officer (with the title as written), a director, or an owner of more than 10%. */
const role = z.object({
  kind: z.enum(['officer', 'director', 'large owner']),
  title: z.string().trim().min(1).max(120).optional().catch(undefined),
});

const filing = z.object({
  filed: z.string().date(),
  url: z.string().regex(/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.xml$/i),
  read_at: z.string().datetime({ offset: true }).nullable(),
  transactions: z.array(z.unknown()).min(1),
  /** The issuer as SEC lists it. Filings stored before the scan kept it have none. */
  company: z.string().trim().min(1).max(160).optional().catch(undefined),
  /** Filings stored before the scan kept it have none, and a role that does not read is left out: the trade stays. */
  role: role.optional().catch(undefined),
});

type Trade = z.infer<typeof trade> & { symbol: string; filed: string; url: string; readAt: string | null; company?: string; role?: InsiderRole };
export type InsiderFeed =
  | { status: 'empty' | 'unavailable' }
  | { status: 'ready'; scanned: string; covered: number; candidates: number; partial: boolean; notReadBySymbol: Record<string, number | null>; trades: Trade[] };

type DocumentRead = {
  symbol: string;
  filed: string;
  company: string | undefined;
  roleKey: string | undefined;
  lines: Trade[];
};

/** A transaction can legitimately repeat within a form. For disagreeing copies, keep each
 * identical line only as often as every copy reports it, regardless of transaction order. */
function commonLines(first: Trade[], next: Trade[]): Trade[] {
  const key = (line: Trade) => JSON.stringify([line.date, line.side, line.shares, line.price_usd, line.value_usd]);
  const counts = new Map<string, number>();
  for (const line of next) counts.set(key(line), (counts.get(key(line)) ?? 0) + 1);
  return first.filter((line) => {
    const id = key(line);
    const count = counts.get(id) ?? 0;
    if (!count) return false;
    counts.set(id, count - 1);
    return true;
  });
}

/** Use filing dates for the window. A delayed filing can disclose a much earlier transaction. */
export function buildInsiderFeed(scanned: string, candidates: number, rows: { symbol: string; filings: unknown; notRead?: unknown }[]): InsiderFeed {
  const stamp = new Date(scanned);
  if (!Number.isFinite(stamp.getTime())) return { status: 'unavailable' };
  const end = stamp.toISOString().slice(0, 10);
  stamp.setUTCDate(stamp.getUTCDate() - 29);
  const start = stamp.toISOString().slice(0, 10);
  // Null quarantines the URL for the entire scan, including any further copies.
  const documents = new Map<string, DocumentRead | null>();
  // The scan checks up to six recent forms. Only an explicit zero establishes coverage.
  // Its unread count spans 90 days, so we cannot tell which missing forms belong in these 30.
  const coverage = new Map<string, number | null>();
  const firstRead = new Map<string, unknown[]>();
  for (const row of rows) {
    if (!Array.isArray(row.filings)) {
      coverage.set(row.symbol, null);
      continue;
    }
    // Repeating the same prediction adds no evidence. Two different lists for the same
    // company must not silently combine into a purportedly complete read.
    const prior = firstRead.get(row.symbol);
    if (prior && row.notRead === coverage.get(row.symbol) && JSON.stringify(prior) === JSON.stringify(row.filings)) continue;
    if (!prior) firstRead.set(row.symbol, row.filings);
    const count = row.notRead;
    const known = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0;
    coverage.set(row.symbol, known && !coverage.has(row.symbol) ? count : null);
    for (const raw of row.filings) {
      const parsed = filing.safeParse(raw);
      const url = parsed.success ? parsed.data.url : (raw as { url?: unknown } | null)?.url;
      const previous = typeof url === 'string' ? documents.get(url) : undefined;
      // Compare before filtering by date. A contradictory filing day could otherwise hide
      // a second issuer outside the window and leave the first one looking certain.
      const roleKey = parsed.success ? JSON.stringify(parsed.data.role) : undefined;
      if (!parsed.success || previous === null || (previous && (
        previous.symbol !== row.symbol || previous.filed !== parsed.data.filed ||
        (previous.company && parsed.data.company && previous.company !== parsed.data.company) ||
        (previous.roleKey && roleKey && previous.roleKey !== roleKey)
      ))) {
        coverage.set(row.symbol, null);
        if (previous) coverage.set(previous.symbol, null);
        if (typeof url === 'string') documents.set(url, null);
        continue;
      }
      const doc = parsed.data;
      const lines: Trade[] = [];
      for (const item of doc.transactions) {
        const tx = trade.safeParse(item);
        if (!tx.success) {
          coverage.set(row.symbol, null);
          continue;
        }
        lines.push({ ...tx.data, symbol: row.symbol, filed: doc.filed, url: doc.url, readAt: doc.read_at, ...(doc.company ? { company: doc.company } : {}), ...(doc.role ? { role: doc.role } : {}) });
      }
      if (!previous) {
        documents.set(doc.url, { symbol: row.symbol, filed: doc.filed, company: doc.company, roleKey, lines });
        continue;
      }
      const shared = commonLines(previous.lines, lines);
      if (shared.length !== previous.lines.length || shared.length !== lines.length ||
          previous.company !== doc.company || previous.roleKey !== roleKey) coverage.set(row.symbol, null);
      // Remember known identities for later conflicts, even when an older copy omits a field.
      previous.company ??= doc.company;
      previous.roleKey ??= roleKey;
      // Show only metadata supported by every copy. Never promote a later copy's optional fields.
      previous.lines = shared.map((line) => {
        const kept = { ...line };
        if (!doc.company) delete kept.company;
        if (!doc.role) delete kept.role;
        if (line.readAt !== doc.read_at) kept.readAt = null;
        return kept;
      });
    }
  }
  if (!firstRead.size) return { status: 'unavailable' };
  const covered = [...coverage.values()].filter((count) => count === 0).length;
  const partial = covered !== candidates || covered !== coverage.size;
  const trades = [...documents.values()].flatMap((doc) => doc?.lines ?? []).filter(({ filed }) => filed >= start && filed <= end);
  trades.sort((a, b) => b.filed.localeCompare(a.filed) || (b.date ?? '').localeCompare(a.date ?? ''));
  return { status: 'ready', scanned, covered, candidates, partial, notReadBySymbol: Object.fromEntries(coverage), trades };
}

/** Public scan data under the existing read policy. Do not fetch hundreds of SEC documents on page load. */
export async function readInsiderFeed(): Promise<InsiderFeed> {
  try {
    const db = await createSupabaseServerClient();
    if (!db) return { status: 'empty' };
    const runs = await db.from('emerging_winner_runs').select('id,started_at,candidate_count')
      .order('started_at', { ascending: false }).limit(1);
    if (runs.error) return { status: 'unavailable' };
    const run = runs.data?.[0];
    if (!run) return { status: 'empty' };
    const rows = await db.from('emerging_winner_predictions').select('symbol,filings:payload->insider_filings,notRead:payload->insider_filings_not_read')
      .eq('run_id', run.id).order('symbol').limit(500);
    if (rows.error || !rows.data) return { status: 'unavailable' };
    return buildInsiderFeed(run.started_at, run.candidate_count, rows.data);
  } catch {
    return { status: 'unavailable' };
  }
}
