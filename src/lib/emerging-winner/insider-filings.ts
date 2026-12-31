import { createSupabaseServerClient } from '@/lib/supabase/server';
import { keptForm4Read, readForm4FromSec, type Form4Read } from '@/lib/sec/form4';
import { FORM4_CODES, type Form4Other } from '@/lib/sec/form4-codes';
import { insidersFresh } from './insider-age';
import type { EmergingWinnerResult } from './types';

export type InsiderFilingsRead =
  | {
      status: 'available';
      filings: NonNullable<EmergingWinnerResult['insider_filings']>;
      /** When the trades were read (ISO): the scan time, or the time SEC EDGAR was read. */
      predictedAt: string;
      /** Where the read came from: the emerging-winners scan, or SEC EDGAR read for this page (row 634). */
      origin?: 'scan' | 'sec';
      /** Filings in the 90-day window that were not read; left out for a scan stored before it kept the count. */
      notRead?: number;
      /** Share lines that are not purchases or sales. Left out for a scan stored before it kept them. */
      other?: Form4Other[];
      /** Filings the scan read before it kept those lines: what they held is not known. */
      otherNotKept?: number;
      /** The scan's read is over 14 days old and SEC gave no newer one: it must be said with its day. */
      old?: true;
    }
  | { status: 'not-us' }
  | { status: 'unclear' }
  | { status: 'unavailable' };

type SavedRead = Extract<InsiderFilingsRead, { status: 'available' }>;

/** The latest stored scan for this symbol, when it kept the filing details. Older payloads lack them. */
async function storedRead(symbol: string): Promise<SavedRead | null> {
  try {
    const client = await createSupabaseServerClient();
    if (!client) return null;
    const { data, error } = await client
      .from('emerging_winner_predictions')
      .select('predicted_at,payload')
      .eq('symbol', symbol)
      .order('predicted_at', { ascending: false })
      .limit(1);
    if (error || !data?.[0]) return null;
    const row = data[0] as { predicted_at: string; payload: EmergingWinnerResult };
    if (!Array.isArray(row.payload.insider_filings)) return null;
    const notRead = row.payload.insider_filings_not_read;
    const other = row.payload.insider_other;
    const otherNotKept = row.payload.insider_other_not_kept;
    return {
      status: 'available',
      filings: row.payload.insider_filings,
      predictedAt: row.predicted_at,
      origin: 'scan',
      ...(typeof notRead === 'number' ? { notRead } : {}),
      ...(Array.isArray(other)
        ? { other: other.map((line) => ({ ...line, meaning: Object.hasOwn(FORM4_CODES, line.code) ? FORM4_CODES[line.code]! : null })) }
        : {}),
      ...(typeof otherNotKept === 'number' && otherNotKept > 0 ? { otherNotKept } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Insider Form 4 trades for a ticker page. The scan's stored read comes first while it is no more than 14 days old;
 * past that, and for any other US name, the page reads SEC EDGAR itself (row 634), so the trades are not locked inside
 * the emerging-winners scorecard. A name SEC does not cover says so instead of "unavailable".
 */
export async function getInsiderFilings(symbol: string): Promise<InsiderFilingsRead> {
  const stored = await storedRead(symbol);
  if (stored && insidersFresh(stored.predictedAt, new Date())) return stored;
  const sec = await readForm4FromSec(symbol).catch((): Form4Read => ({ status: 'unavailable' }));
  return elseSaved(fromSec(sec), stored);
}

/**
 * SEC's answer, else the scan's old read, marked as old. A company SEC no longer lists did file the forms the scan read,
 * so its old read is kept too. A ticker SEC ties to no single company gets no trades at all.
 */
function elseSaved(sec: InsiderFilingsRead, saved: SavedRead | null): InsiderFilingsRead {
  return saved && (sec.status === 'unavailable' || sec.status === 'not-us') ? { ...saved, old: true } : sec;
}

function fromSec(sec: Form4Read): InsiderFilingsRead {
  if (sec.status !== 'available') return sec;
  return { status: 'available', filings: sec.filings, predictedAt: sec.readAt, origin: 'sec', notRead: sec.notRead, ...(sec.other?.length ? { other: sec.other } : {}) };
}

/**
 * What is already known of a name's insider trades, without asking SEC EDGAR: the scan's stored read while it is
 * recent, else the last SEC read kept in the cache, else the scan's old one. Null when none is there. More about names
 * the trades on the closed row from this, so opening the page never waits on SEC; the open panel reads in full.
 */
export async function getInsiderFilingsKept(symbol: string): Promise<InsiderFilingsRead | null> {
  const stored = await storedRead(symbol);
  if (stored && insidersFresh(stored.predictedAt, new Date())) return stored;
  const kept = await keptForm4Read(symbol);
  return kept || stored ? elseSaved(kept ? fromSec(kept) : { status: 'unavailable' }, stored) : null;
}
