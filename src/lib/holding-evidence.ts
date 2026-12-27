/**
 * Evidence on a check-in's reason: which of the facts Lyra holds on a company speak to what the reader typed, and
 * which way each one points for the company (holding-confidence-v3.html). Pure, and run in the reader's own browser:
 * the reason is matched here by its words and never leaves for a model or anyone else. No AI writes or weighs any of
 * it, and nothing here says whether the reason is right.
 */

/** What a fact is about. */
export type Subject = 'sales' | 'profit' | 'margin' | 'cash' | 'debt' | 'shares' | 'insiders' | 'contracts' | 'trend';

export interface EvidenceFact {
  id: string;
  /** Which way it points for the company, never for the reason: "debt is too high" can be right. */
  side: 'for' | 'against';
  subject: Subject;
  /** "Sales up 22% on a year earlier". */
  fact: string;
  /** Where it is from and its day: "Quarterly results, 19 Nov · company filing". */
  source: string;
  /** The filing or record itself. Null for a sum Lyra makes from daily closes. */
  href: string | null;
}

/** What /api/holdings/evidence answers. */
export interface EvidenceRead {
  /** Ordered: the newest and plainest first. */
  facts: EvidenceFact[];
  /** What could not be read this time, in plain words: "insider trades". */
  notRead: string[];
  /** False for a company listed outside the US, whose accounts Lyra does not read. */
  usFilings: boolean;
  /** When it was looked up (ISO). */
  at: string;
}

const SUBJECT_WORDS: Record<Subject, string> = {
  sales: 'sales',
  profit: 'profit',
  margin: 'margins',
  cash: 'cash',
  debt: 'debt',
  shares: 'share count',
  insiders: 'insider trades',
  contracts: 'government contracts',
  trend: 'price trend',
};

/** The words a reason can use for each subject. A word can point at two: "results" are both sales and profit. */
const WORDS: [RegExp, Subject[]][] = [
  [/\b(sales?|sell(s|ing)?|sold|revenues?|demand|grow(s|n|ing|th)?|customers?|clients?|orders?|backlog|bookings?|subscribers?|users?|data ?cent(re|er)s?|cloud|market share)\b/, ['sales']],
  [/\b(profits?|profitab(le|ility)|earnings?|eps|income|loss(es)?|losing money|makes? money)\b/, ['profit']],
  [/\b(results?|quarter(ly)?|beats?|guidance|forecasts?|outlook)\b/, ['sales', 'profit']],
  [/\b(margins?|costs?|pricing|price rises?|efficien(t|cy))\b/, ['margin']],
  [/\b(cash|free cash flow|dividends?)\b/, ['cash']],
  [/\bbuy ?backs?\b/, ['cash', 'shares']],
  [/\b(debts?|borrow(s|ed|ing)?|loans?|balance sheet|refinanc(e|es|ed|ing))\b/, ['debt', 'cash']],
  [/\b(dilut(e|es|ed|ion|ive)|share count|new shares|share issues?)\b/, ['shares']],
  [/\b(insiders?|ceo|founders?|directors?|executives?)\b/, ['insiders']],
  [/\b(contracts?|government|defen[cs]e|pentagon|military|army|navy|federal)\b/, ['contracts']],
  [/\b(momentum|trend(s|ing)?|uptrend|downtrend|rally(ing)?|rallie[sd]|breakout)\b/, ['trend']],
];

/** What a reason is about, as far as Lyra can look it up. Empty when none of its words name anything Lyra reads. */
export function subjectsIn(reason: string): Subject[] {
  const text = reason.toLowerCase().replace(/[-_/]+/g, ' ');
  return [...new Set(WORDS.flatMap(([words, subjects]) => (words.test(text) ? subjects : [])))];
}

const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** As many a side as fit a phone without a scroll. */
const A_SIDE = 3;

export interface EvidenceSide {
  facts: EvidenceFact[];
  /** Set when none of them are about the reason: what stands in their place, or that there is nothing. */
  note: string | null;
}

export interface Evidence {
  /** "Looked up: sales and profit", or that the reason could not be looked up. */
  about: string;
  /** False when no word of the reason, or no reason at all, pointed at something Lyra reads. */
  onReason: boolean;
  for: EvidenceSide;
  against: EvidenceSide;
}

function side(which: EvidenceFact['side'], facts: readonly EvidenceFact[], subjects: readonly Subject[]): EvidenceSide {
  const all = facts.filter((fact) => fact.side === which);
  if (subjects.length === 0) return { facts: all.slice(0, A_SIDE), note: all.length ? null : 'None in what Lyra reads.' };
  const on = all.filter((fact) => subjects.includes(fact.subject));
  if (on.length) return { facts: on.slice(0, A_SIDE), note: null };
  // The other side is never left blank without a word: what else points that way is shown, and said to be something else.
  return all.length
    ? { facts: all.slice(0, A_SIDE - 1), note: `Nothing on ${listed(subjects.map((subject) => SUBJECT_WORDS[subject]))}. On other things:` }
    : { facts: [], note: 'None in what Lyra reads.' };
}

/** The facts set beside a reason: for and against the company, always both. */
export function evidenceOn(reason: string, facts: readonly EvidenceFact[]): Evidence {
  const subjects = subjectsIn(reason);
  const about = subjects.length
    ? `Looked up: ${listed(subjects.map((subject) => SUBJECT_WORDS[subject]))}`
    : reason.trim() ? 'Lyra has no figures on that reason. This is what it does have.' : 'You gave no reason, so this is all Lyra has.';
  return { about, onReason: subjects.length > 0, for: side('for', facts, subjects), against: side('against', facts, subjects) };
}

/** What was not looked at, always said: news first, because nothing Lyra keeps tells good news from bad. */
export function notCheckedWords({ notRead, usFilings }: Pick<EvidenceRead, 'notRead' | 'usFilings'>): string {
  return `Not checked: ${listed(['news', ...(usFilings ? [] : ['company accounts, which Lyra reads for US companies only']), ...notRead])}`;
}
