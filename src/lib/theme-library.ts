/**
 * What each theme means and where each company's place in it comes from. The definitions are content/theme-library.jsonl.
 * A theme is Lyra's own grouping: it is never the industry a company files under with the SEC (emerging-winner/industries.ts).
 */
import libraryData from '@/lib/generated/theme-library.json';
import { localDayIso, writtenDay } from '@/lib/local-day';
import { RESEARCH_AS_OF, RESEARCH_MONTH } from '@/lib/research-as-of';
import { withFilingQuestion, type FilingQuestion } from '@/lib/theme-filings';
import { getThemeCompanies, type ThemeCompany } from '@/lib/world-radar';

/*
 * THE RULE for a company's tie to a theme (`exposure`). Ask what it sells in this theme, not how big or important it is.
 *   direct        it makes, builds or runs the finished thing the theme is about (`finished`)
 *   supplier      it sells parts, materials, tools or power that go into the finished thing, or are used to make it
 *   second-order  it does neither: it buys the finished thing, invests in it, or gains from it
 * A company that does two of these takes the first that is true. The same company can differ between themes: a chip
 * factory makes the finished thing in semiconductors, and supplies a part of it in AI infrastructure.
 */

export interface ThemeDefinition {
  slug: string;
  /** Goes up by one whenever what counts, or does not, changes. */
  version: number;
  /** The day the definition was last read against the theme's companies. */
  reviewed: string;
  /** The finished thing the theme is about. A company's tie to the theme is read against it (THE RULE below). */
  finished: string;
  includes: string[];
  excludes: string[];
  /** Other names people use for the same theme. */
  aliases: string[];
  /** One company that plainly belongs, and why. */
  example: { symbol: string; why: string };
}

export const THEME_LIBRARY: ThemeDefinition[] = libraryData as ThemeDefinition[];

export const themeDefinition = (slug: string): ThemeDefinition | undefined => THEME_LIBRARY.find((entry) => entry.slug === slug);

const DAY_MS = 86_400_000;
const isDay = (value: string | undefined): value is string => {
  const at = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
};

/** A source speaks for a role for a year. After that the role is due another look, whatever the price has done since. */
export function roleReviewDue(sourceDate: string): string {
  const at = new Date(`${sourceDate}T00:00:00Z`);
  at.setUTCFullYear(at.getUTCFullYear() + 1);
  return at.toISOString().slice(0, 10);
}

/** Where a company's place in its theme comes from: a dated publication, or Lyra's own view with none behind it. */
export type RoleBasis = { kind: 'published'; date: string; due: string; overdue: boolean } | { kind: 'lyra-view' };

export function roleBasis(company: Pick<ThemeCompany, 'sourceUrl' | 'sourceDate'>, today: string): RoleBasis {
  const { sourceUrl, sourceDate } = company;
  // A publication dated after today cannot stand behind a role yet.
  if (!sourceUrl || !isDay(sourceDate) || sourceDate > today) return { kind: 'lyra-view' };
  const due = roleReviewDue(sourceDate);
  return { kind: 'published', date: sourceDate, due, overdue: today > due };
}

/** The site a publication is on, such as "ir.amprius.com". Null when the address cannot be read. */
function publicationSite(url: string): string | null {
  try { return new URL(url).hostname.replace(/^www\./, '') || null; } catch { return null; }
}

/**
 * Where a company's role comes from, in words, for Ask: the site and day of the publication behind it, when Lyra last
 * looked, and what is still open. The theme page shows the same facts. A role with no dated publication says so.
 */
export function roleSourceWords(
  company: Pick<ThemeCompany, 'sourceUrl' | 'sourceDate' | 'roleChecked' | 'openQuestion'>,
  today: string = localDayIso(new Date()),
): string {
  const basis = roleBasis(company, today);
  const site = basis.kind === 'published' ? publicationSite(company.sourceUrl!) : null;
  const words = basis.kind === 'published' && site
    ? [`Source for this role: ${site}, ${writtenDay(basis.date)}.`]
    : ['This role is Lyra’s own view, with no dated source.'];
  words.push(company.roleChecked ? `Lyra checked it on ${writtenDay(company.roleChecked)}.` : `Lyra assessed it in ${RESEARCH_AS_OF}.`);
  // A source newer than Lyra's last look was not part of it.
  const newer = basis.kind === 'published' && site && (company.roleChecked ? basis.date > company.roleChecked : basis.date.slice(0, 7) > RESEARCH_MONTH);
  if (newer) words.push('That source was published after Lyra’s look at the role.');
  if (basis.kind === 'published' && site && basis.overdue) words.push(`That source is over a year old, and the role has been due another check since ${writtenDay(basis.due)}.`);
  if (company.openQuestion) words.push(`Still open: ${company.openQuestion}`);
  return words.join(' ');
}

export type ReviewReason = 'open-question' | 'no-source' | 'old-source';
export interface RoleReview { company: ThemeCompany; reason: ReviewReason }

const FIRST: ReviewReason[] = ['open-question', 'no-source', 'old-source'];

/**
 * The roles that need another look, the most serious first: one a publication has put in question, one with no
 * publication, then one whose source is over a year old. A company is in the queue once, for its first reason.
 */
export function roleReviewQueue(companies: ThemeCompany[], today: string): RoleReview[] {
  return companies
    .flatMap((company): RoleReview[] => {
      const basis = roleBasis(company, today);
      const reason = company.openQuestion ? 'open-question' : basis.kind === 'lyra-view' ? 'no-source' : basis.overdue ? 'old-source' : null;
      return reason ? [{ company, reason }] : [];
    })
    .sort((a, b) => FIRST.indexOf(a.reason) - FIRST.indexOf(b.reason) || a.company.symbol.localeCompare(b.company.symbol));
}

export interface ThemeEvidence {
  companies: number;
  /** Companies whose publication came out in the seven days to today, newest first. An older one is never new, however lately Lyra read it. */
  newThisWeek: ThemeCompany[];
  /** The newest publication of all, so an empty week still says how old the evidence is. */
  newest: ThemeCompany | null;
  /** Every company whose source is over a year old, one with an open question among them. */
  oldSources: number;
  queue: RoleReview[];
}

/** `asked` is what new SEC filings put in question, by ticker (theme-filings.ts). */
export function themeEvidence(slug: string, today: string, asked: Record<string, FilingQuestion> = {}): ThemeEvidence {
  const companies = getThemeCompanies(slug).map((company) => withFilingQuestion(company, asked[company.symbol]));
  const published = companies
    .filter((company) => roleBasis(company, today).kind === 'published')
    .sort((a, b) => b.sourceDate!.localeCompare(a.sourceDate!) || a.symbol.localeCompare(b.symbol));
  return {
    companies: companies.length,
    newThisWeek: published.filter((company) => Date.parse(today) - Date.parse(company.sourceDate!) < 7 * DAY_MS),
    newest: published[0] ?? null,
    oldSources: published.filter((company) => today > roleReviewDue(company.sourceDate!)).length,
    queue: roleReviewQueue(companies, today),
  };
}
