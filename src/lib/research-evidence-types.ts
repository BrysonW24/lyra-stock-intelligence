/** What a look for evidence brings back for one company. Shared by the route and the browser. */
export interface FoundEvidence {
  /** Steady across reads. */
  id: string;
  title: string;
  /** "SEC filing", "Headline", "US contract", "SEC fund filing, to 30 Sep". */
  source: string;
  /** The public day it carries (YYYY-MM-DD). */
  day: string;
  href?: string;
  /** Its day can be weeks before it was public: an insider's purchase, or a contract. */
  late?: true;
}

/**
 * How many days back Lyra keeps each kind, where that is short enough to be missed between two visits: a headline is
 * cleared after 10 days (scripts/prune-old-rows.sql), the filing list holds 30 (sec/filings-live.ts), and an investor's
 * newest quarterly filing takes the place of the one before it.
 */
export const KEPT_DAYS: Readonly<Record<string, number>> = { headlines: 10, filings: 30, 'fund changes': 90 };

export interface EvidenceRead {
  items: FoundEvidence[];
  /** What was read, in the reader's words: "filings", "headlines". What Lyra does not read for the company is in neither list. */
  read: string[];
  /** What should have been read and was not. */
  failed: string[];
}
