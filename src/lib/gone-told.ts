/**
 * Which companies on a reader's own lists have left the market and have not been told about yet. "Got it" is kept with
 * the other things put away on Home (next-away.ts), so the server draws the page without it and it stays per account.
 */
import { endedListing, type EndedListing } from '@/lib/ended-listings';
import { putAwayBy } from '@/lib/next-away';

export interface GoneCompany {
  listing: EndedListing;
  /** False when it is only watched. */
  held: boolean;
}

export const goneKey = (listing: EndedListing) => `gone:${listing.symbol}:${listing.ended}`;

type Rows = readonly { symbol: string }[];

export function goneToTell(own: { portfolio: Rows; watchlist: Rows }, reader: string, away: readonly string[]): GoneCompany[] {
  const told = putAwayBy(reader, away);
  const held = new Set(own.portfolio.map((row) => row.symbol.toUpperCase()));
  const all = new Set([...held, ...own.watchlist.map((row) => row.symbol.toUpperCase())]);
  return [...all].flatMap((symbol) => {
    const listing = endedListing(symbol);
    return listing && !told.has(goneKey(listing)) ? [{ listing, held: held.has(symbol) }] : [];
  });
}
