/** Evidence about a named business, separate from the scanner's score and the reader's book. */
import { MAX_AGE_DAYS, type AnnualFigures } from '@/lib/sec/parse';
import { knownGroupName } from '@/lib/group-names';
import { partsAfter } from '@/lib/score-change';
import { comparedDelta } from '@/lib/score-comparison';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { roleSourceWords } from '@/lib/theme-library';
import { companyChainPosition } from '@/lib/value-chain';
import { getTheme, THEME_COMPANIES } from '@/lib/world-radar';
import { detectInjectionAttempt } from '@/lib/ai/guardrails/injection';
import { containsPaymentCard } from '@/lib/ai/guardrails/privacy';
import type { DashboardData, SignalRow } from '@/types/scanner';

export interface ResearchLine {
  title: string;
  detail: string;
  sinceResults?: boolean;
  /** Short, dated lines drawn by Ask itself. Never parsed from a model's answer. */
  business?: { change: string; context: string; source: string };
  comparison?: { text: string; others?: string; source: string; othersSource?: string };
  /** Where this line's figures are from and their day, in words short enough to stand beside the closed list. */
  from?: string;
  more?: string[];
  url?: string;
}
export interface CompanyResearch {
  symbol: string;
  /** The name the scan lists it under, so an answer that writes "Micron" is read as being about MU. */
  companyName?: string;
  lines: ResearchLine[];
}

const DAY = 86_400_000;
export const FILING_DATES_UNVERIFIED = 'Lyra could not verify a current reporting period and filing date, so it skipped the financial health checks.';

export function knownDay(day: string, now: number) {
  const at = Date.parse(day);
  return /^\d{4}-\d\d-\d\d$/.test(day) && at <= now && new Date(at).toISOString().slice(0, 10) === day;
}

/** The prompt, small-company risk notes and separately read health card all need an eligible annual filing. */
export function currentAnnualFiling({ periodEnd, filed }: AnnualFigures, now: number): boolean {
  return knownDay(periodEnd, now) && knownDay(filed, now) && filed >= periodEnd &&
    now - Date.parse(periodEnd) <= MAX_AGE_DAYS * DAY;
}

const clean = (label: string) => label.replace(/\s+/g, ' ').trim();
export function sourceText(text: string | undefined, max: number): string | null {
  if (!text || text.length > max || containsPaymentCard(text) || detectInjectionAttempt(text) ||
    /[<>\u200B-\u200F\u202A-\u202E\u2066-\u2069]|https?:\/\/|\S+@\S+/i.test(text)) return null;
  return clean(text) || null;
}

/**
 * "US$38 million" to stand beside "US$38,000,000". An answer that says an award the short way had its sentence cut
 * as an invented number, and the award went with it; the figure check only knows the forms it was sent. One
 * decimal, and "about" when that rounds. Null under a million, where the full figure is how it is said.
 */
export function usdInWords(amount: number): string | null {
  if (!Number.isFinite(amount) || amount < 1e6) return null;
  const billions = amount >= 999.95e6;
  const unit = billions ? 1e9 : 1e6;
  const short = Math.round((amount / unit) * 10) / 10;
  return (Math.round(short * unit) === Math.round(amount) ? '' : 'about ') + 'US$' + short + (billions ? ' billion' : ' million');
}

function industry(value?: string) {
  const label = sourceText(value, 58);
  return label && /^[a-z][a-z &.,()/+-]+$/i.test(label) && !/^(unknown|unspecified|n\/a|other|unclassified|none|not available)$/i.test(label) ? label : null;
}

function basis(row: SignalRow) {
  if (row.scoredOn === 'daily') {
    const day = row.scoredDay ?? row.scoredThrough;
    return day && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day ? 'daily close ' + day : null;
  }
  return row.lastUpdated && Number.isFinite(Date.parse(row.lastUpdated)) ? 'hourly scan ' + new Date(row.lastUpdated).toISOString() : null;
}

const signed = (n: number) => n > 0 ? '+' + n : String(n);

/** Compare the whole matched set, never just the best performing names. Never infer an industry from a theme. */
function peerLines(data: DashboardData, target: SignalRow): ResearchLine[] {
  const names = new Map((data.tickers ?? []).map((ticker) => [ticker.symbol, ticker]));
  const ticker = names.get(target.symbol);
  const sector = industry(ticker?.industry);
  const group = knownGroupName(ticker?.category);
  const label = sector ?? group;
  if (!label) return [];
  const peers = [...new Map(data.signals.filter((s) => {
    const other = names.get(s.symbol);
    if (s.sample || s.symbol === target.symbol || !other || other.isActive === false || !/^[A-Z0-9.-]{1,14}$/.test(s.symbol)) return false;
    return sector ? industry(other.industry)?.toLowerCase() === sector.toLowerCase() : group === knownGroupName(other.category);
  }).map((s) => [s.symbol, s])).values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
  const date = basis(target);
  // A change across a missing trading day is not compared, for this name or for another.
  const delta = comparedDelta(target);
  const moved = (s: SignalRow) => comparedDelta(s) ?? 0;
  const comparable = peers.filter((s) => date && basis(s) === date && Number.isFinite(s.score) && Number.isFinite(comparedDelta(s)));
  const movers = comparable.filter((s) => moved(s) > 0).length;
  const sample = (comparable.length ? comparable : peers).slice(0, 3).map((s) => s.symbol);
  const rows: ResearchLine[] = [{ title: sector ? 'Industry' : 'Scan group', detail: label + '.', more: sample.length ? ['Others in this group include ' + sample.join(', ') + '.'] : [] }];
  if (date && comparable.length >= 2 && delta !== null && Number.isFinite(delta) && Number.isFinite(target.score)) {
    const down = comparable.filter((s) => moved(s) < 0).length;
    const flat = comparable.length - movers - down;
    rows.push({
      title: 'Score changes',
      detail: target.symbol + ' ' + signed(delta) + ' points' + partsAfter(target) + '.',
      // The comparison is of scan scores only. Neither a theme nor an editorial group identifies an industry.
      ...(sector ? { comparison: {
        text: `${target.symbol}'s scan score ${delta > 0 ? 'rose' : delta < 0 ? 'fell' : 'held steady'}.`,
        others: `Among ${comparable.length} others in ${sector}, ${movers} rose, ${down} fell and ${flat} held steady.`,
        source: 'Lyra ' + date,
      } } : {}),
      more: [
        'Of ' + comparable.length + ' other names with comparable scores, ' +
          movers + ' rose, ' + down + ' fell and ' + flat + ' held steady.',
        'Lyra ' + date + '.',
      ],
    });
  }
  return rows;
}

function editorialLines(symbol: string): ResearchLine[] {
  const business = THEME_COMPANIES.find((c) => c.symbol === symbol);
  if (!business) return [];
  const theme = getTheme(business.theme);
  const position = companyChainPosition(symbol);
  const nodes = position?.positions ?? [];
  const subjects = [...new Set(nodes.map((p) => p.themeName))].slice(0, 3);
  const label = subjects.length ? subjects.join(', ') : theme?.name;
  const lines: ResearchLine[] = [];
  if (label) lines.push({ title: 'Theme notes, ' + RESEARCH_AS_OF, detail: label + '.', more: [business.whatItDoes || business.whyItMatters, roleSourceWords(business)] });
  const tight = nodes.slice().sort((a, b) => b.node.bottleneck - a.node.bottleneck)[0]?.node;
  if (tight) {
    const adjacent = THEME_COMPANIES.filter((c) => c.symbol !== symbol && c.nodes.includes(tight.id)).slice(0, 2).map((c) => c.symbol);
    const inputs = tight.commodities.slice(0, 3);
    lines.push({
      title: 'Supply chain, ' + RESEARCH_AS_OF,
      detail: tight.name + '.',
      more: [
        tight.whyItMatters,
        ...(inputs.length ? ['Inputs include ' + inputs.join(', ') + '.'] : []),
        ...(adjacent.length ? ['Other companies mapped here include ' + adjacent.join(', ') + '.'] : []),
      ],
    });
  }
  if (theme?.falsifier) lines.push({ title: 'What could weaken the theme', detail: theme.falsifier });
  return lines;
}

/** Each company is several reads, some of them at SEC, and all of them start together. */
export const RESEARCHED_AT_ONCE = 3;

/** The named companies that have a real row in the scan, once each. */
function scannedNames(data: DashboardData, symbols: readonly string[]): SignalRow[] {
  if (data.unavailable || data.mode === 'demo') return [];
  return [...new Set(symbols)].flatMap((symbol) => data.signals.find((s) => s.symbol === symbol && !s.sample) ?? []);
}

/** Explicit names take priority over an unrelated open page or a previous question. */
export function researchFor(data: DashboardData, symbols: readonly string[]): CompanyResearch[] {
  return scannedNames(data, symbols).slice(0, RESEARCHED_AT_ONCE)
    .map((signal) => ({ symbol: signal.symbol, companyName: signal.companyName, lines: [...peerLines(data, signal), ...editorialLines(signal.symbol)] }));
}

/** Named, scanned, and past the most that are read for one answer. Said to the model and the reader, never dropped quietly. */
export function researchLeftOut(data: DashboardData, symbols: readonly string[]): string[] {
  return scannedNames(data, symbols).slice(RESEARCHED_AT_ONCE).map(({ symbol }) => symbol);
}

/**
 * Whose words a line is, said on the line itself when they are Lyra's own. These notes reach a model beside a
 * company's release and the headlines about it, and a model gave one to the source of the line next to it.
 */
function owner(title: string): string {
  if (title === 'What could weaken the theme') return ` (Lyra's own note of ${RESEARCH_AS_OF}, not the company's words or any outlet's)`;
  return /^(?:Theme notes|Supply chain), /.test(title) ? " (Lyra's own note, not the company's words or any outlet's)" : '';
}

export function researchText(research: CompanyResearch[], leftOut: readonly string[] = []): string {
  return [
    ...research.filter((entry) => entry.lines.length).map(({ symbol, lines }) =>
      [symbol, ...lines.map((line) => line.title + owner(line.title) + ': ' + [line.detail, ...(line.more ?? [])].join(' '))].join('\n')),
    ...(leftOut.length ? [[
      `Not read for this answer: ${leftOut.join(', ')}.`,
      'No accounts, news or filings are given for them here.',
      "Never use another company's for them.",
    ].join('\n')] : []),
  ].join('\n\n');
}
