import { roundsToNothing } from '@/lib/format';
import { QUALITY_MAX, qualityScore } from '@/lib/fundamentals';
import { writtenDay } from '@/lib/local-day';
import type { FundamentalsRow } from '@/lib/sec/read';

/** A company whose latest annual figures were read. */
export type FiledRow = Extract<FundamentalsRow, { state: 'ok' }>;

/** "$130.5B", "-$420M", "-". A filing's figures are in US dollars, which the source line says, on the list and on an opened company. */
export function usd(value: number | null): string {
  if (value === null) return '-';
  const size = Math.abs(value);
  const [scale, suffix] = size >= 1e9 ? [1e9, 'B'] : size >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
  return `${value < 0 ? '-' : ''}$${(size / scale).toLocaleString('en-US', { maximumFractionDigits: size / scale >= 100 ? 0 : 1 })}${suffix}`;
}

export const percent = (value: number) => `${value.toFixed(1)}%`;

/** "up 15.1%", "down 3.2%", "unchanged". */
export function changeWords(value: number): string {
  if (roundsToNothing(value, 1)) return 'unchanged';
  return `${value > 0 ? 'up' : 'down'} ${percent(Math.abs(value))}`;
}

// Both the ranking and the opened company must use the same annual filing.
export function filingMargins({ figures }: Pick<FiledRow, 'figures'>) {
  const margin = figures.marginFiling;
  const sameFiling = margin && /^\d{10}-\d{2}-\d{6}$/.test(margin.accession) &&
    margin.periodEnd === figures.periodEnd && margin.filed === figures.filed;
  return {
    gross: sameFiling && Number.isFinite(margin.gross) && margin.gross === figures.grossMargin ? figures.grossMargin : null,
    operating: sameFiling && Number.isFinite(margin.operating) && margin.operating === figures.operatingMargin ? figures.operatingMargin : null,
  };
}

/** Lyra's blend, or null when the filing leaves out a figure it needs. */
export function quality(row: FiledRow): number | null {
  const { revenue, revenueGrowth, freeCashFlow } = row.figures;
  const grossMargin = filingMargins(row).gross;
  if (revenue === null || revenue <= 0 || revenueGrowth === null || grossMargin === null || freeCashFlow === null) return null;
  return qualityScore({ revenueGrowthYoY: revenueGrowth, grossMargin, freeCashFlow, revenue });
}

export const qualityWords = (score: number) => `${Math.round(score)} of ${QUALITY_MAX}`;

/** The year before is worked out from this year and its growth, as the filing's two years gave it. Null when either is missing. */
export function yearBefore({ figures }: FiledRow): number | null {
  const { revenue, revenueGrowth } = figures;
  if (revenue === null || revenue <= 0 || revenueGrowth === null || revenueGrowth <= -100) return null;
  return revenue / (1 + revenueGrowth / 100);
}

/**
 * Where the figures came from: the company's own filing list at SEC for the form it files, found by
 * SEC's company number (the ticker only where no number is cached; SEC does not know every ticker).
 */
export const secFilingsUrl = (row: Pick<FiledRow, 'symbol' | 'cik' | 'figures'>) =>
  `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(row.cik ?? row.symbol)}&type=${encodeURIComponent(row.figures.form.replace(/\/A$/, ''))}&dateb=&owner=include&count=10`;

export const yearTo = (row: FiledRow) => `Year to ${writtenDay(row.figures.periodEnd)}`;

/** One way to rank the companies: its chip, its card's words, and what each row says and draws. */
export type Rank = {
  chip: string;
  title: string;
  bars: string;
  value: (row: FiledRow) => number | null;
  /** The row's second line: the ranked figure first. */
  line: (row: FiledRow) => string;
  /** The figure is itself a rise or a fall, so its bar is green or red. */
  moves?: boolean;
  /** Where the figure has an end of its own, a full bar is that end. Without one it is the largest of all the companies. */
  end?: number;
};

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
/** Revenue after another figure. Left out when the filing reports none. */
const withRevenue = (words: string, { figures }: FiledRow) => (figures.revenue === null ? words : `${words} · revenue ${usd(figures.revenue)}`);

export type RankName = 'revenue' | 'growth' | 'margin' | 'quality';
/** The four chips, in the drawn order. */
export const RANK_NAMES: readonly RankName[] = ['revenue', 'growth', 'margin', 'quality'];

export const RANKS: Record<RankName, Rank> = {
  revenue: {
    chip: 'Revenue',
    title: 'Largest by revenue',
    bars: 'Bars show revenue for the latest full year',
    value: (row) => row.figures.revenue,
    line: ({ figures: { revenue, revenueGrowth } }) =>
      revenue === null ? 'No revenue reported' : [usd(revenue), revenueGrowth === null ? '' : changeWords(revenueGrowth)].filter(Boolean).join(' · '),
  },
  growth: {
    chip: 'Growth',
    title: 'Fastest growing',
    bars: 'Bars show the change in revenue on the year before',
    value: (row) => row.figures.revenueGrowth,
    line: (row) => withRevenue(row.figures.revenueGrowth === null ? 'No growth to show' : capital(changeWords(row.figures.revenueGrowth)), row),
    moves: true,
  },
  margin: {
    chip: 'Margin',
    title: 'Highest gross margin',
    bars: 'Bars show gross margin for the latest full year',
    value: (row) => filingMargins(row).gross,
    end: 100,
    line: (row) => {
      if (row.figures.grossMargin === null) return withRevenue('No gross margin reported', row);
      const { gross } = filingMargins(row);
      return withRevenue(gross === null ? 'No verified gross margin' : percent(gross), row);
    },
  },
  quality: {
    chip: 'Quality',
    title: 'Highest quality score',
    bars: `Bars show Lyra's quality score, out of ${QUALITY_MAX}`,
    value: quality,
    end: QUALITY_MAX,
    line: (row) => {
      const score = quality(row);
      return withRevenue(score === null ? 'No quality score' : qualityWords(score), row);
    },
  },
};

/** Highest first. A missing figure goes last. */
export function rankedBy(rows: FiledRow[], { value }: Rank): FiledRow[] {
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return y - x;
  });
}
