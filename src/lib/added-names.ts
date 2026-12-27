/**
 * A company someone added by hand is on file in the shared list of stocks, so it can be priced for them. Which
 * companies people added is theirs: no copy kept for everyone may hold one (kept-reads.ts).
 */

/** The category such a company is filed under. */
export const ADDED_BY_HAND = 'user_logged';

/**
 * Whether a company on file is one Lyra lists for everyone. One the scan skips was added by hand, whatever it is filed
 * under, unless it is switched off: those are companies Lyra used to scan.
 */
export function listedForEveryone(ticker: { category?: string | null; scan_enabled?: boolean | null; is_active?: boolean | null }): boolean {
  if (ticker.category === ADDED_BY_HAND) return false;
  return ticker.scan_enabled !== false || ticker.is_active === false;
}
