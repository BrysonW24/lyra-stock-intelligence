/**
 * Which companies every reader may be shown, and a reader's own beside them. SERVER-ONLY.
 *
 * A list for everyone holds the companies Lyra scans and the ones it used to (`isListed`). The ones a reader added are
 * read here, by the server, from the tickers that reader holds, watches or traded. Never pass a ticker that came from
 * the page or the request.
 */
import dashboardColumns from '@/lib/dashboard-columns.json';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** What the app writes as the category of a company someone added (lib/supabase/ticker.ts, api/trades). */
const ADDED = 'user_logged';

/** One Lyra scans, whoever first added it, or one of its own that was switched off: pages say "no longer covered". An empty value is neither. */
export const isListed = (row: { category?: string | null; is_active?: boolean | null; scan_enabled?: boolean | null }): boolean =>
  row.scan_enabled === true || (row.is_active === false && Boolean(row.category) && row.category !== ADDED);

export interface OwnName {
  symbol: string;
  company_name: string | null;
  sector: string | null;
  industry: string | null;
  category: string | null;
  exchange: string | null;
  is_active: boolean | null;
  scan_enabled: boolean | null;
  scan_timeframe: string | null;
}

/** The companies behind a reader's own tickers. Empty when they could not be read: each then shows by its ticker. */
export async function readOwnNames(own: readonly string[]): Promise<OwnName[]> {
  const symbols = [...new Set(own)];
  if (symbols.length === 0) return [];
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) return [];
    const { data, error } = await admin.from('stock_tickers').select(dashboardColumns.stock_tickers.join(', ')).in('symbol', symbols).limit(1000);
    return error ? [] : ((data ?? []) as unknown as OwnName[]);
  } catch {
    return [];
  }
}
