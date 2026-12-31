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

export interface EvidenceRead {
  items: FoundEvidence[];
  /** What was read, in the reader's words: "filings", "headlines". What Lyra does not read for the company is in neither list. */
  read: string[];
  /** What should have been read and was not. */
  failed: string[];
}
