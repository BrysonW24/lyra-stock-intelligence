/**
 * New evidence this week, across every theme: what came out, which companies are due a check, and what is still open.
 * One read for the whole list, by the same rules each theme's own page uses (theme-library.ts). Nothing is fetched.
 */
import type { FilingQuestion } from '@/lib/theme-filings';
import { roleBasis, roleReviewDue } from '@/lib/theme-library';
import { getThemeCompanies, getThemes, type ThemeCompany } from '@/lib/world-radar';

/**
 * Where a company stands today. It has one state, the first of these that is true:
 *   question    a publication, or a new SEC filing, put its place in the theme in doubt
 *   no-source   nothing published stands behind its place
 *   old         its source is over a year old
 *   new         its source came out in the seven days to today
 *   current     its source is under a year old
 */
export type EvidenceState = 'question' | 'no-source' | 'old' | 'new' | 'current';

export interface EvidenceCompany {
  symbol: string;
  name: string;
  theme: string;
  state: EvidenceState;
  /** The day its source came out, or null where it has none. Never the day Lyra read it. */
  published: string | null;
  /** Its `openQuestion` is the filing's, where a filing asked it. */
  company: ThemeCompany;
  /** The filing behind its question. Absent where Lyra's own check asked it. */
  filing?: FilingQuestion;
}

export interface EvidenceTheme {
  slug: string;
  name: string;
  companies: EvidenceCompany[];
  /** Old sources and missing ones together. */
  toCheck: number;
}

export interface EvidenceWeek {
  /** The seven days to today, oldest first, each with what came out on it. */
  days: { date: string; companies: EvidenceCompany[] }[];
  /** Everything that came out in the week, oldest first. One with an open question is here too, and still counts as a question. */
  cameOut: EvidenceCompany[];
  /** Every company once, so these add up to `total`. */
  counts: { new: number; toCheck: number; questions: number; current: number; total: number };
  questions: EvidenceCompany[];
  /** Themes with something new first, then an open question, then the most to check. */
  themes: EvidenceTheme[];
  /** The newest publication of all, for a week that brought none. */
  newest: EvidenceCompany | null;
  /** The sources that turn a year old next, soonest first, with the last day each one counts as under a year. */
  dueNext: { company: EvidenceCompany; due: string }[];
}

const DAY_MS = 86_400_000;
const DUE_SHOWN = 6;
const dayBefore = (today: string, days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
const bySymbol = (a: EvidenceCompany, b: EvidenceCompany) => a.symbol.localeCompare(b.symbol);

/** A question from Lyra's own check stands before one from a filing: it was asked with the source read. */
function read(given: ThemeCompany, today: string, weekStart: string, asked: FilingQuestion | undefined): EvidenceCompany {
  const filing = given.openQuestion ? undefined : asked;
  const company = filing ? { ...given, openQuestion: filing.question } : given;
  const basis = roleBasis(company, today);
  const published = basis.kind === 'published' ? basis.date : null;
  const state: EvidenceState = company.openQuestion
    ? 'question'
    : basis.kind === 'lyra-view'
      ? 'no-source'
      : basis.overdue
        ? 'old'
        : basis.date >= weekStart
          ? 'new'
          : 'current';
  return { symbol: company.symbol, name: company.name, theme: company.theme, state, published, company, ...(filing ? { filing } : {}) };
}

/** `today` is a plain day, such as "2026-12-31". `asked` is what new filings put in question, by ticker (theme-filings.ts). */
export function evidenceWeek(today: string, companies: ThemeCompany[] = getThemeCompanies(), asked: Record<string, FilingQuestion> = {}): EvidenceWeek {
  const weekStart = dayBefore(today, 6);
  const all = companies.map((company) => read(company, today, weekStart, asked[company.symbol])).sort(bySymbol);
  const count = (...states: EvidenceState[]) => all.filter(({ state }) => states.includes(state)).length;
  const dated = all.filter((one): one is EvidenceCompany & { published: string } => one.published !== null);
  const cameOut = dated.filter(({ published }) => published >= weekStart).sort((a, b) => a.published.localeCompare(b.published) || bySymbol(a, b));
  const has = (theme: EvidenceTheme, state: EvidenceState) => theme.companies.filter((one) => one.state === state).length;
  return {
    days: Array.from({ length: 7 }, (_, index) => {
      const date = dayBefore(today, 6 - index);
      return { date, companies: cameOut.filter(({ published }) => published === date) };
    }),
    cameOut,
    counts: { new: count('new'), toCheck: count('old', 'no-source'), questions: count('question'), current: count('current'), total: all.length },
    questions: all.filter(({ state }) => state === 'question'),
    themes: getThemes()
      .map(({ slug, name }): EvidenceTheme => {
        const own = all.filter(({ theme }) => theme === slug);
        return { slug, name, companies: own, toCheck: own.filter(({ state }) => state === 'old' || state === 'no-source').length };
      })
      .filter((theme) => theme.companies.length > 0)
      .sort((a, b) => has(b, 'new') - has(a, 'new') || has(b, 'question') - has(a, 'question') || b.toCheck - a.toCheck || a.name.localeCompare(b.name)),
    newest: [...dated].sort((a, b) => b.published.localeCompare(a.published) || bySymbol(a, b))[0] ?? null,
    dueNext: dated
      .map((company) => ({ company, due: roleReviewDue(company.published) }))
      .filter(({ due }) => due >= today)
      .sort((a, b) => a.due.localeCompare(b.due) || bySymbol(a.company, b.company))
      .slice(0, DUE_SHOWN),
  };
}

/** Why a company with a code on file is under no industry. Each is a group of its own, since neither means there is no code. */
export const NOT_PLACED = { group: "In none of Lyra's industry groups", old: 'Industry last read over 35 days ago' } as const;

/**
 * The same companies by the industry each files under. The caller gives the industry, from the code on the company's SEC
 * filings: it is never worked out from a theme. The groups with no industry come last, and a company with no code is under
 * null at the very end, so a missing code is seen.
 */
export function evidenceByIndustry(companies: EvidenceCompany[], industryOf: (symbol: string) => string | null): { industry: string | null; companies: EvidenceCompany[] }[] {
  const groups = new Map<string | null, EvidenceCompany[]>();
  const place = (industry: string | null) => (industry === null ? 3 : industry === NOT_PLACED.old ? 2 : industry === NOT_PLACED.group ? 1 : 0);
  for (const company of companies) {
    const industry = industryOf(company.symbol);
    groups.set(industry, [...(groups.get(industry) ?? []), company]);
  }
  return [...groups]
    .map(([industry, own]) => ({ industry, companies: own }))
    .sort((a, b) => place(a.industry) - place(b.industry) || b.companies.length - a.companies.length || (a.industry ?? '').localeCompare(b.industry ?? ''));
}
