/**
 * Why a ticker stopped standing for its company, in plain words: the company was bought, or it trades under a new
 * ticker. Checked by hand against a public source, in contracts/ended-listings.json, which the messages read too.
 */
import contract from '../../contracts/ended-listings.json';

export interface EndedListing {
  symbol: string;
  /** The day it happened (YYYY-MM-DD): from then on the letters no longer price this company. */
  ended: string;
  /** For a row: "Bought by Skyworks, 5 Oct 2026". */
  short: string;
  /** What happened and when, and what each share became when the company's own notice was read for it. */
  sentence: string;
  /** One more thing a holder should know, when there is one. */
  note: string | null;
  /** The ticker the same shares trade under now; null when the company was bought. */
  now: string | null;
  source: { name: string; url: string };
  /** What one share was worth on the day it ended, for testing old rankings. Left out when not known: never read that as 0. */
  final?: { worth: number; currency: string; how: string; source: { name: string; url: string } };
}

const LISTINGS: readonly EndedListing[] = contract.listings;

export const ENDED_SYMBOLS: readonly string[] = LISTINGS.map((listing) => listing.symbol);

export function endedListing(symbol: string): EndedListing | null {
  const upper = symbol.trim().toUpperCase();
  return LISTINGS.find((listing) => listing.symbol === upper) ?? null;
}

/** Whether the letters had stopped standing for the company by `day`: a results day or a dividend from then on is not coming. */
export function hasEndedBy(symbol: string | null | undefined, day: string): boolean {
  const listing = symbol ? endedListing(symbol) : null;
  return listing !== null && listing.ended <= day.slice(0, 10);
}

/** What to do about a saved holding of it. Lyra never swaps the shares or moves the holding itself. */
export function holdingAdvice(listing: EndedListing): string[] {
  return [
    'Your holding is kept as you saved it.',
    listing.now ? `To see its price here, add it as ${listing.now} and remove ${listing.symbol}.` : "Your broker's records show what you received for it.",
  ];
}
