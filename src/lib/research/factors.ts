/**
 * The nine factors rank.ts takes, for every scanned company, from what Lyra already stores. Research only: a place
 * among the scanned companies, never a forecast. No weight is set here and nothing is asked of an outside source.
 *
 * ONE RULE SCALES ALL NINE. Each factor starts as one plain figure a company, higher being better. Its value is the
 * share of the other measured companies below it, less the share above it: 1 is the highest, -1 the lowest, 0 the
 * middle, and equal figures share one place. So no figure is called good or bad by a level somebody picked. Fewer than
 * five others is no comparison (MIN_PEERS), and gives no value.
 *
 * THE FIGURES
 * - technical: the recovery score of the newest finished day, from daily closes: the one the company's own page and Radar
 *   show. The timer /api/ingestion/radar-scores keeps it after each session (radar_score_days, migration 168) and never
 *   changes a kept one. A company with none has no value: the hourly score is another measure, and never stands in.
 * - financial: sales growth on the year before, and operating margin. Each is placed, and the value is the mean of the two.
 * - funds: tracked funds that opened or added to it in their newest filed quarter, less those that cut or left it.
 *   Read from the whole stored filing. The app's own fund reader keeps only the holdings it shows, the largest, and
 *   most of what it leaves out are cuts. Only a line checked against the quarter before counts.
 * - insiders: over twelve months of filings, (bought - sold) / (bought + sold) in dollars, without sales planned ahead.
 *   No trades is nought: the filings were read. A company whose insiders file nothing with SEC has no value (it does
 *   not apply), and one whose filings have not been read has none either (not collected).
 * - awards: net US federal contract dollars over two years, against the company's market value. None won is nought, but
 *   only for a company that was matched to a contract record.
 * - chain: how far its links of the AI supply chain have moved over about three months. A person put each company on its
 *   links (contracts/world/instruments.json), and no filing was read for it. So a company on no link is one Lyra holds
 *   nothing for, never one with no suppliers or customers.
 * - theme: the same for its wider themes, or for its industry when it is in no theme.
 *   In both, everyone in a group has the group's one figure, so equal places. Without its own price each would have a
 *   slightly different one, in the exact reverse of how they did: the company that fell most would have the best others.
 * - news: the average tone of its headlines over ten days, as Lyra's own word count scored them. No longer, because
 *   the nightly clean-up keeps only those days of them (ticker_news_map in scripts/prune-old-rows.sql).
 * - downside: the deepest fall from a high, on closing prices over 180 days. The smallest fall is best. No longer,
 *   because the scanner puts only those days on today's shares after a split (LOOKBACK_PERIOD_DAYS in
 *   workers/stock_scanner/config.py). An older close can be from before a split, and would read as a crash.
 *
 * NO VALUE IS NEVER NOUGHT. It comes with its reason, and `not-read` (the store did not answer) is kept apart from
 * `not-collected` (it answered, and Lyra holds none).
 */
import { hasEndedBy } from '@/lib/ended-listings';
import { oldestCountingPeriod } from '@/lib/world-radar';
import { FACT_DAYS, INSIDER_DAYS, MIN_PEERS } from '@/lib/ingestion/company-facts';
import type { FilingRow } from '@/lib/investor-filings';
import { closeOn, isTradingDayOn, nyParts } from '@/lib/market-calendar';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/paging';
import { WORLD_INSTRUMENTS, type WorldInstrument } from '@/lib/world/instruments';
import { readStoredSessions, type StoredSeries } from '@/lib/world/stored';
import type { RankingInput } from './rank';

/**
 * The name of these rules. Change it in the same commit as any change to how a figure is worked out, placed, aged or
 * sourced: a saved result is only comparable with others under the same name.
 */
export const FACTORS_VERSION = 'factors-2';

/** In the order rank.ts weighs them. */
export const FACTORS = ['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside'] as const;
export type Factor = (typeof FACTORS)[number];

export type MissingReason =
  /** The store did not answer, so nothing is known. */
  | 'not-read'
  /** Lyra holds no figure for this company, or too few companies have one to compare. */
  | 'not-collected'
  /** There is one, and it is past its limit. `asOf` says from when. */
  | 'too-old'
  /** The factor does not fit this company. */
  | 'not-applicable';

export interface FactorReading {
  factor: Factor;
  /** -1 to 1, or null with `missing` saying why. */
  value: number | null;
  /** The figures behind the value, before they were placed. Empty when there are none. */
  figures: Record<string, number>;
  /** The source's own day, YYYY-MM-DD: when the figure was true, never when it was asked for. */
  asOf: string | null;
  /**
   * The day the source made it public, YYYY-MM-DD: the latest, where a factor rests on several rows. A filing's is the
   * day it was filed, a headline's the day it ran, a price's its own trading day. Null when the source gives no such
   * day (company figures, contract totals, insiders with no trade filed), never a guess.
   */
  publicOn: string | null;
  /**
   * When Lyra read it from the source, as a full time, the latest of several rows. Null when the stored row does not
   * say: prices and the score made from them, and contract totals, which carry only the research run's own time.
   */
  readAt: string | null;
  source: string;
  missing: MissingReason | null;
}

/** Goes straight into `rank`. */
export interface CompanyFactors extends RankingInput {
  readings: FactorReading[];
}

const SOURCES: Record<Factor, string> = {
  technical: 'Lyra recovery score, from daily prices',
  financial: 'Finnhub company figures',
  funds: 'SEC 13F filings',
  insiders: 'SEC Form 4 filings',
  awards: 'USAspending.gov',
  chain: 'Daily closes of the companies on its supply chain links',
  theme: 'Daily closes of the companies in its themes, or in its industry when it is in no theme',
  news: 'Stored headlines, tone scored by Lyra',
  downside: 'Stored closing prices',
};

const DAY_MS = 86_400_000;
/** What a nightly or hourly job may miss before its figure is too old: a week, as price-context-live.ts has it. */
const NIGHTLY_DAYS = 7;
/** What the nightly clean-up keeps. Never more than it: see `news` above. */
const NEWS_DAYS = 10;
/** The scanner's own lookback. Never more than it: see `downside` above. */
const DOWNSIDE_DAYS = 180;
/** Fewer companies than this is no average for a theme, as world/theme-ranks.ts has it. */
const MIN_NAMES = 3;
/** How old each kind may be, in days, for a screen that says a figure is past it. The rest have no limit in days. */
export const LIMIT_DAYS: Partial<Record<Factor, number>> = {
  technical: NIGHTLY_DAYS,
  financial: NIGHTLY_DAYS + 1,
  insiders: INSIDER_DAYS,
  awards: FACT_DAYS,
  downside: NIGHTLY_DAYS,
};
/** The supply chain links among an instrument's themes. */
const CHAIN_PREFIX = 'ai-';

type Numeric = number | string | null | undefined;

export interface StoredFactors {
  /** The companies scanned. */
  symbols: readonly string[];
  /** Each part is null when it could not be read. */
  /** The kept daily scores. One with no score says only that the day had none, and `scored_day` is the session it was made from. */
  scores: readonly { symbol: string; scored_day: string | null; score: Numeric }[] | null;
  company: readonly { symbol: string; snapshot_date: string; read_at: string | null; revenue_growth_yoy: Numeric; operating_margin: Numeric }[] | null;
  /** The tracked funds' filings, whole. */
  funds: readonly (Pick<FilingRow, 'manager_id' | 'period_end' | 'filing_date' | 'positions'> & { fetched_at: string | null })[] | null;
  insiders: readonly { symbol: string; as_of: string; read_at: string; value: unknown }[] | null;
  /** The nightly research run, which holds the two-year contract totals. */
  research: readonly { symbol: string; predicted_at: string; market_cap: Numeric; domains: unknown; contract_search?: string | null }[] | null;
  sessions: ReadonlyMap<string, StoredSeries> | null;
  news: readonly { ticker: string | null; published_at: string; created_at: string | null; sentiment_score: Numeric }[] | null;
  /** Finnhub's industry for each company, from the weekly list. */
  industries: readonly { symbol: string; industry: string | null }[] | null;
  /** The bar that closed each trading day of the last year. */
  closes: readonly { symbol: string; candle_time: string; close: Numeric }[] | null;
}

interface Dates {
  asOf: string;
  publicOn: string | null;
  readAt: string | null;
}
type Found = ({ figures: Record<string, number> } & Dates) | ({ missing: MissingReason; held?: Record<string, number> } & Partial<Dates>);
type Finder = (symbol: string) => Found;

const NONE: Found = { missing: 'not-collected' };
const unread: Finder = () => ({ missing: 'not-read' });

function num(value: Numeric): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const dayOf = (at: string) => at.slice(0, 10);
const marketDay = (at: string) => nyParts(new Date(at)).date;
/** The newest of these, whatever zone each is written in. Null when any is missing: the newest is then not known. */
const latest = (times: readonly (string | null)[]) =>
  times.length && times.every((t) => t) ? new Date(Math.max(...times.map((t) => Date.parse(t!)))).toISOString() : null;
const ageDays = (at: string, now: Date) => (now.getTime() - Date.parse(at)) / DAY_MS;

/** The share of the others below, less the share above. Null with fewer than MIN_PEERS others. */
export function place(figure: number, all: readonly number[]): number | null {
  const others = all.length - 1;
  if (others < MIN_PEERS) return null;
  return (all.filter((v) => v < figure).length - all.filter((v) => v > figure).length) / others;
}

/** Each company's newest row by its own time. */
function newest<T>(rows: readonly T[], symbolOf: (row: T) => string, at: (row: T) => string): Map<string, T> {
  const found = new Map<string, T>();
  for (const row of rows) {
    const held = found.get(symbolOf(row));
    if (!held || at(row) > at(held)) found.set(symbolOf(row), row);
  }
  return found;
}

function technical({ scores }: StoredFactors, now: Date): Finder {
  if (!scores) return unread;
  const held = scores.flatMap(({ symbol, scored_day: day, score }) => {
    const figure = num(score);
    return day && figure !== null ? [{ symbol, day, score: figure }] : [];
  });
  const rows = newest(held, (r) => r.symbol, (r) => r.day);
  const today = new Date(nyParts(now).date);
  return (symbol) => {
    const row = rows.get(symbol);
    if (!row) return NONE;
    const dates = { asOf: row.day, publicOn: row.day, readAt: null };
    return ageDays(row.day, today) > NIGHTLY_DAYS ? { missing: 'too-old', ...dates } : { figures: { score: row.score }, ...dates };
  };
}

function financial({ company }: StoredFactors, now: Date): Finder {
  if (!company) return unread;
  const rows = newest(company, (r) => r.symbol, (r) => r.snapshot_date);
  return (symbol) => {
    const row = rows.get(symbol);
    const [salesGrowthPct, operatingMarginPct] = [num(row?.revenue_growth_yoy), num(row?.operating_margin)];
    // Half of it would be a different measure from everybody else's.
    if (!row || salesGrowthPct === null || operatingMarginPct === null) return NONE;
    const dates = { asOf: dayOf(row.snapshot_date), publicOn: null, readAt: latest([row.read_at]) };
    return ageDays(dates.asOf, now) > NIGHTLY_DAYS + 1 ? { missing: 'too-old', ...dates } : { figures: { salesGrowthPct, operatingMarginPct }, ...dates };
  };
}

const FUND_STEP: Record<string, number> = { new: 1, increase: 1, hold: 0, reduce: -1, exit: -1 };

function funds({ funds: filings }: StoredFactors, now: Date): Finder {
  if (!filings) return unread;
  const counting = filings.filter((f) => f.period_end >= oldestCountingPeriod(now) && f.filing_date <= dayOf(now.toISOString()));
  const books = [...newest(counting, (f) => f.manager_id, (f) => f.period_end).values()];
  return (symbol) => {
    const named = books.flatMap(({ positions, ...filing }) => {
      const lines = (positions ?? []).filter((line) => line.symbol === symbol);
      return lines.length ? [{ ...filing, steps: lines.flatMap((line) => (line.comparison_verified ? FUND_STEP[line.action] ?? [] : [])) }] : [];
    });
    // A fund that never names a company says nothing about it. With no filing at all, nothing was looked at.
    if (!named.length) return { missing: books.length ? 'not-applicable' : 'not-collected' };
    const checked = named.filter(({ steps }) => steps.length);
    if (!checked.length) return NONE;
    // A fund counts once, however many share classes it lists.
    const net = checked.map(({ steps }) => Math.sign(steps.reduce((sum, v) => sum + v, 0)));
    return {
      figures: { netFunds: net.reduce((sum, v) => sum + v, 0), fundsNaming: net.length },
      asOf: checked.map((one) => one.period_end).sort()[0]!,
      publicOn: checked.map((one) => one.filing_date).sort().pop()!,
      readAt: latest(checked.map((one) => one.fetched_at)),
    };
  };
}

/** Dollars bought, and sold outside a plan. A month holds, for each role, [bought, sold, sold on a plan, ...]. */
function insiderDollars(value: unknown): { bought: number; sold: number } | null {
  const months = (value as { months?: unknown } | null)?.months;
  if (!months || typeof months !== 'object') return null;
  const sums = Object.values(months).flatMap((roles) => Object.values((roles ?? {}) as Record<string, unknown>)).filter(Array.isArray);
  const total = (at: number) => sums.reduce((sum: number, part: unknown[]) => sum + Math.max(0, num(part[at] as Numeric) ?? 0), 0);
  return { bought: total(0), sold: Math.max(0, total(1) - total(2)) };
}

/** The day the newest purchase or sale was filed. A line holds [role, "b" or "s", day filed, ...]. */
function newestFiled(value: unknown): string | null {
  const lines = (value as { latest?: unknown } | null)?.latest;
  const days = (Array.isArray(lines) ? lines : []).map((line: unknown) => (Array.isArray(line) ? line[2] : null)).filter((day): day is string => typeof day === 'string');
  return days.sort().pop() ?? null;
}

/** The worker read SEC's list and none of the company's insiders has a filing there (insiders.py, NONE_FILED). */
const noneFiled = (value: unknown) => (value as { none_filed?: unknown } | null)?.none_filed === true;

function insiders({ insiders: facts }: StoredFactors, now: Date): Finder {
  if (!facts) return unread;
  const rows = newest(facts, (r) => r.symbol, (r) => r.read_at);
  return (symbol) => {
    const row = rows.get(symbol);
    const dollars = insiderDollars(row?.value);
    // No row, or one with no months: the filings have not been read, which is never "no trades".
    if (!row || (!dollars && !noneFiled(row.value))) return NONE;
    // as_of is the day the filings were read up to. The day the newest one was filed is in the row itself.
    const dates = { asOf: dayOf(row.as_of), publicOn: newestFiled(row.value), readAt: latest([row.read_at]) };
    if (ageDays(row.read_at, now) > INSIDER_DAYS) return { missing: 'too-old', ...dates };
    // Its insiders may report at home instead: nothing here to weigh, and no nought either.
    if (!dollars) return { missing: 'not-applicable', ...dates };
    const { bought, sold } = dollars;
    return { figures: { balance: bought + sold ? (bought - sold) / (bought + sold) : 0, boughtUsd: bought, soldUsd: sold }, ...dates };
  };
}

function awardDollars(domains: unknown): number | null {
  const parts = Array.isArray(domains) ? (domains as { key?: string; subsignals?: { name?: string; value?: Numeric }[] }[]) : [];
  return num(parts.find((d) => d?.key === 'government')?.subsignals?.find((s) => s?.name === 'contract_value_usd')?.value);
}

function awards({ research }: StoredFactors, now: Date): Finder {
  if (!research) return unread;
  // The newest run that knew the total: a run that could not match the company says nothing against an earlier one.
  const available = research.filter((r) => ageDays(r.predicted_at, now) >= 0);
  const totals = available.filter((r) => awardDollars(r.domains) !== null);
  const rows = newest(totals.filter((r) => (num(r.market_cap) ?? 0) > 0), (r) => r.symbol, (r) => r.predicted_at);
  // A known total is evidence of a match even without the market value needed for comparison.
  const matched = newest(totals, (r) => r.symbol, (r) => r.predicted_at);
  // A search that ran and found no record keeps its day. Without one the company has not been read, which is never "no match".
  const searched = newest(available.filter((r) => r.contract_search === 'no-match' && ageDays(r.predicted_at, now) <= FACT_DAYS), (r) => r.symbol, (r) => r.predicted_at);
  return (symbol) => {
    const row = rows.get(symbol);
    const none = searched.get(symbol);
    const total = matched.get(symbol);
    // An expired comparison cannot hide a current total that lacks market value.
    if ((!row || ageDays(row.predicted_at, now) > FACT_DAYS) &&
        total && ageDays(total.predicted_at, now) <= FACT_DAYS &&
        (!none || Date.parse(total.predicted_at) >= Date.parse(none.predicted_at))) {
      return { missing: 'not-collected', asOf: dayOf(total.predicted_at), held: { awardsUsd: awardDollars(total.domains)! } };
    }
    if (!row) return none ? { ...NONE, asOf: dayOf(none.predicted_at) } : NONE;
    const dates = { asOf: dayOf(row.predicted_at), publicOn: null, readAt: null };
    // Totals over two years move slowly, so they keep as long as the company facts do.
    if (ageDays(row.predicted_at, now) > FACT_DAYS) return { missing: 'too-old', ...dates };
    const awardsUsd = awardDollars(row.domains)!;
    return { figures: { shareOfValuePct: (awardsUsd / num(row.market_cap)!) * 100, awardsUsd }, ...dates };
  };
}

interface Moved {
  pct: number;
  /** The day of its newest price. */
  latest: string;
}

/** When the stored window of daily closes begins, in milliseconds. */
const windowStart = (sessions: ReadonlyMap<string, StoredSeries>) =>
  [...sessions.values()].map((s) => s.bars.times[0]! * 1000).filter(Number.isFinite).reduce((a, b) => Math.min(a, b), Infinity);

/** How far each company moved over the stored window, for those with prices over all of it. */
function moves(sessions: ReadonlyMap<string, StoredSeries>, now: Date): Map<string, Moved> {
  const from = windowStart(sessions) + NIGHTLY_DAYS * DAY_MS;
  const found = new Map<string, Moved>();
  for (const [symbol, { bars, latest }] of sessions) {
    const [first, last] = [bars.closes[0]!, bars.closes[bars.closes.length - 1]!];
    if (bars.times[0]! * 1000 <= from && first > 0 && last > 0 && ageDays(latest, now) <= NIGHTLY_DAYS + 1) found.set(symbol, { pct: (last / first - 1) * 100, latest });
  }
  return found;
}

/** The instrument a company is listed as: its own ticker, or the one that says it is also listed under it. */
const instrumentOf = (symbol: string, stocks: readonly WorldInstrument[]) =>
  stocks.find((i) => i.symbol === symbol) ?? stocks.find((i) => i.alsoListed?.includes(symbol));

/** `all` holds the company itself when it has a price, in the same order for every member, so one group is one figure. */
function groupFigures(groups: readonly { all: readonly Moved[]; others: readonly Moved[] }[]): { figures: Record<string, number> } & Dates {
  const average = (of: 'all' | 'others') => mean(groups.map((group) => mean(group[of].map((m) => m.pct))));
  const days = groups.flatMap(({ all }) => all.map((m) => m.latest)).sort();
  return { figures: { groupMovedPct: average('all'), othersMovedPct: average('others') }, asOf: days[0]!, publicOn: days[days.length - 1]!, readAt: null };
}

function neighbours({ sessions }: StoredFactors, now: Date, wanted: (theme: string) => boolean, instruments: readonly WorldInstrument[]): Finder {
  if (!sessions) return unread;
  const moved = moves(sessions, now);
  const stocks = instruments.filter((i) => i.kind === 'stock');
  return (symbol) => {
    const own = instrumentOf(symbol, stocks);
    const themes = (own?.themes ?? []).filter(wanted);
    // Nobody has placed it. That is a gap in Lyra's list, not a fact about the company.
    if (!themes.length) return NONE;
    const groups = themes
      .map((theme) => {
        const members = stocks.filter((i) => i.themes?.includes(theme));
        return { all: members.flatMap((i) => moved.get(i.symbol) ?? []), others: members.filter((i) => i !== own).flatMap((i) => moved.get(i.symbol) ?? []) };
      })
      .filter(({ others }) => others.length >= MIN_NAMES);
    return groups.length ? groupFigures(groups) : NONE;
  };
}

/** How far a company's industry has moved among the scanned companies, over the same window as the themes. */
function industry({ symbols, sessions, closes, industries }: StoredFactors, now: Date, instruments: readonly WorldInstrument[]): Finder {
  if (!sessions || !closes || !industries) return unread;
  const start = windowStart(sessions);
  const stocks = instruments.filter((i) => i.kind === 'stock');
  // Two listings of one company count once.
  const companyOf = (symbol: string) => instrumentOf(symbol, stocks)?.symbol ?? symbol;
  const industryOf = new Map(industries.flatMap((row) => (row.industry?.trim() ? [[row.symbol, row.industry.trim()] as const] : [])));
  const groups = new Map<string, Map<string, Moved>>();
  const bars = barsSince(closes, start);
  for (const symbol of new Set(symbols)) {
    const [name, own] = [industryOf.get(symbol), bars.get(symbol)];
    if (!name || !own) continue;
    const [first, last] = [own[0]!, own[own.length - 1]!];
    const at = new Date(last.at).toISOString();
    if (first.at > start + NIGHTLY_DAYS * DAY_MS || ageDays(at, now) > NIGHTLY_DAYS + 1) continue;
    const group = groups.get(name) ?? new Map<string, Moved>();
    if (!group.has(companyOf(symbol))) group.set(companyOf(symbol), { pct: (last.close / first.close - 1) * 100, latest: marketDay(at) });
    groups.set(name, group);
  }
  return (symbol) => {
    const group = groups.get(industryOf.get(symbol) ?? '');
    if (!group) return NONE;
    const others = [...group].filter(([company]) => company !== companyOf(symbol)).map(([, moved]) => moved);
    // The industry page's own limit: under five others there is no comparison.
    if (others.length < MIN_PEERS) return NONE;
    const { figures, ...dates } = groupFigures([{ all: [...group.values()], others }]);
    return { figures: { ...figures, industryOthers: others.length }, ...dates };
  };
}

/** Its themes' figure, and its industry's when there is none. */
function theme(stored: StoredFactors, now: Date, wanted: (theme: string) => boolean, instruments: readonly WorldInstrument[]): Finder {
  const [byTheme, byIndustry] = [neighbours(stored, now, wanted, instruments), industry(stored, now, instruments)];
  return (symbol) => {
    const found = byTheme(symbol);
    return 'figures' in found || found.missing === 'not-read' ? found : byIndustry(symbol);
  };
}

function news({ news: headlines }: StoredFactors, now: Date): Finder {
  if (!headlines) return unread;
  const bySymbol = new Map<string, { tone: number; at: string; readAt: string | null }[]>();
  for (const { ticker, published_at: at, created_at: readAt, sentiment_score } of headlines) {
    const [tone, age] = [num(sentiment_score), ageDays(at, now)];
    if (ticker && tone !== null && age >= 0 && age <= NEWS_DAYS) bySymbol.set(ticker, [...(bySymbol.get(ticker) ?? []), { tone, at, readAt }]);
  }
  return (symbol) => {
    const own = bySymbol.get(symbol);
    if (!own) return NONE;
    const asOf = dayOf(latest(own.map((h) => h.at))!);
    return { figures: { averageTone: mean(own.map((h) => h.tone)), headlines: own.length }, asOf, publicOn: asOf, readAt: latest(own.map((h) => h.readAt)) };
  };
}

/** The deepest fall from a high before it, in percent: 0 or less. */
export function deepestFall(closes: readonly number[]): number {
  let [high, worst] = [-Infinity, 0];
  for (const close of closes) {
    high = Math.max(high, close);
    worst = Math.min(worst, (close / high - 1) * 100);
  }
  return worst;
}

/** Each company's closing prices from this moment on, oldest first. */
function barsSince(closes: NonNullable<StoredFactors['closes']>, since: number): Map<string, { at: number; close: number }[]> {
  const bySymbol = new Map<string, { at: number; close: number }[]>();
  for (const row of closes) {
    const [at, close] = [Date.parse(row.candle_time), num(row.close)];
    if (Number.isFinite(at) && at >= since && close !== null && close > 0) bySymbol.set(row.symbol, [...(bySymbol.get(row.symbol) ?? []), { at, close }]);
  }
  for (const bars of bySymbol.values()) bars.sort((a, b) => a.at - b.at);
  return bySymbol;
}

function downside({ closes }: StoredFactors, now: Date): Finder {
  if (!closes) return unread;
  const bySymbol = barsSince(closes, now.getTime() - DOWNSIDE_DAYS * DAY_MS);
  const start = [...bySymbol.values()].reduce((first, bars) => Math.min(first, bars[0]!.at), Infinity);
  return (symbol) => {
    const bars = bySymbol.get(symbol);
    if (!bars) return NONE;
    const last = new Date(bars[bars.length - 1]!.at).toISOString();
    const asOf = marketDay(last);
    const dates = { asOf, publicOn: asOf, readAt: null };
    if (ageDays(last, now) > NIGHTLY_DAYS) return { missing: 'too-old', ...dates };
    // A shorter life has had fewer chances to fall, so it would look the safer.
    if (bars[0]!.at > start + NIGHTLY_DAYS * DAY_MS) return { missing: 'not-applicable', ...dates };
    return { figures: { deepestFallPct: deepestFall(bars.map((bar) => bar.close)) }, ...dates };
  };
}

/** Which of a factor's figures are placed. The others are kept beside them, to be shown. */
const PLACED: Record<Factor, readonly string[]> = {
  technical: ['score'],
  financial: ['salesGrowthPct', 'operatingMarginPct'],
  funds: ['netFunds'],
  insiders: ['balance'],
  awards: ['shareOfValuePct'],
  chain: ['groupMovedPct'],
  theme: ['groupMovedPct'],
  news: ['averageTone'],
  downside: ['deepestFallPct'],
};

/** Pure: stored rows in, one row a scanned company out, ready for `rank`. */
export function companyFactors(stored: StoredFactors, now: Date, instruments: readonly WorldInstrument[] = WORLD_INSTRUMENTS): CompanyFactors[] {
  const isLink = (theme: string) => theme.startsWith(CHAIN_PREFIX);
  const finders: Record<Factor, Finder> = {
    technical: technical(stored, now),
    financial: financial(stored, now),
    funds: funds(stored, now),
    insiders: insiders(stored, now),
    awards: awards(stored, now),
    chain: neighbours(stored, now, isLink, instruments),
    theme: theme(stored, now, (id) => !isLink(id), instruments),
    news: news(stored, now),
    downside: downside(stored, now),
  };
  const symbols = [...new Set(stored.symbols)];
  const columns = FACTORS.map((factor) => {
    const found = symbols.map(finders[factor]);
    const measured = found.flatMap((one) => ('figures' in one ? [one.figures] : []));
    return found.map((one): FactorReading => {
      const base = { factor, source: SOURCES[factor], asOf: one.asOf ?? null, publicOn: one.publicOn ?? null, readAt: one.readAt ?? null };
      if ('missing' in one) return { ...base, value: null, figures: one.held ?? {}, missing: one.missing };
      const places = PLACED[factor].map((name) => place(one.figures[name]!, measured.map((figures) => figures[name]!)));
      const value = places.includes(null) ? null : mean(places as number[]);
      return { ...base, value, figures: one.figures, missing: value === null ? 'not-collected' : null };
    });
  });
  return symbols.map((symbol, i) => {
    const readings = columns.map((column) => column[i]!);
    return { symbol, factors: readings.map((reading) => reading.value), readings };
  });
}

/** For each factor, how many of these companies have a value, and how many lack one for each reason. */
export function factorCoverage(companies: readonly CompanyFactors[]): { factor: Factor; measured: number; missing: Partial<Record<MissingReason, number>> }[] {
  return FACTORS.map((factor, i) => {
    const missing: Partial<Record<MissingReason, number>> = {};
    let measured = 0;
    for (const { readings } of companies) {
      const reason = readings[i]!.missing;
      if (reason) missing[reason] = (missing[reason] ?? 0) + 1;
      else measured += 1;
    }
    return { factor, measured, missing };
  });
}

/** The start of the bar that closed each finished US trading day since `days` ago. */
export function closingBars(now: Date, days: number): string[] {
  const today = Date.parse(nyParts(now).date);
  return Array.from({ length: days + 1 }, (_, i) => dayOf(new Date(today - (days - i) * DAY_MS).toISOString()))
    .filter((date) => isTradingDayOn(date, 'US') && closeOn(date) <= now)
    .map((date) => new Date(closeOn(date).getTime() - DAY_MS / 48).toISOString());
}

/** Closing bars asked for in one query, so the address stays short. */
const BARS_AT_ONCE = 50;
const PAGES_AT_ONCE = 5;

/**
 * Reads everything the factors need. Null when even the list of scanned companies could not be read.
 *
 * Call it with the present time, and save the result if a day is to be looked back on. Each part is what was stored by
 * then, so already public. A past `now` cannot rebuild that day: insider facts are replaced in place, and headlines,
 * filings and prices are kept by their own dates, not by when they reached Lyra.
 *
 * `server` reads the daily scores alone. Only the server may read that table, and most callers hold a reader's own
 * client, which the store refuses. The scores are the same for everyone and Radar shows them to everyone.
 */
export async function readStoredFactors(
  db: SupabaseLike,
  now: Date,
  sessions: (nowMs: number) => Promise<ReadonlyMap<string, StoredSeries>> = readStoredSessions,
  server: SupabaseLike | null = createSupabaseAdminClient() as unknown as SupabaseLike | null,
): Promise<StoredFactors | null> {
  // `order` names enough columns that a page boundary never repeats or skips a row. A part cut short is not a part.
  const all = async <T>(table: string, columns: string, order: readonly string[], narrow: (query: ReturnType<SupabaseLike['from']>) => ReturnType<SupabaseLike['from']>, store: SupabaseLike | null = db): Promise<T[] | null> => {
    if (!store) return null;
    try {
      const { rows, complete } = await fetchAllRows<T>(
        (from, to) => order.reduce((query, column) => query.order(column), narrow(store.from(table).select(columns))).range(from, to),
        { atOnce: PAGES_AT_ONCE },
      );
      return complete ? rows : null;
    } catch {
      return null;
    }
  };
  const tickers = await all<{ symbol: string }>('stock_tickers', 'symbol', ['symbol'], (q) => q.eq('is_active', true).eq('scan_enabled', true));
  if (!tickers) return null;
  // A company that has left the market is not ranked from its last figures, even while the scan's list still has it.
  const today = nyParts(now).date;
  const symbols = tickers.map((row) => row.symbol).filter((symbol) => !hasEndedBy(symbol, today));
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  const until = now.toISOString();

  const storedCloses = async (): Promise<StoredFactors['closes']> => {
    const bars = closingBars(now, DOWNSIDE_DAYS);
    const rows: NonNullable<StoredFactors['closes']>[number][] = [];
    for (let i = 0; i < bars.length; i += BARS_AT_ONCE) {
      const part = await all<(typeof rows)[number]>('stock_candles', 'symbol,candle_time,close', ['candle_time', 'symbol'], (q) => q.eq('timeframe', '1h').in('candle_time', bars.slice(i, i + BARS_AT_ONCE)));
      if (!part) return null;
      rows.push(...part);
    }
    return rows;
  };
  // The table always holds rows, so an empty answer is a read that failed.
  const storedSessions = async () => {
    const read = await sessions(now.getTime()).catch(() => null);
    return read?.size ? read : null;
  };

  // Twice the limit is asked for, so a figure that has just gone too old is told from one never held.
  const [scores, company, funds, insiders, research, news, industries, closes, series] = await Promise.all([
    all<NonNullable<StoredFactors['scores']>[number]>('radar_score_days', 'symbol,scored_day,score', ['day', 'symbol'], (q) => q.gte('day', dayOf(new Date(Date.parse(today) - NIGHTLY_DAYS * 2 * DAY_MS).toISOString())).lte('day', today), server),
    all<NonNullable<StoredFactors['company']>[number]>('fundamental_snapshots', 'symbol,snapshot_date,read_at,revenue_growth_yoy,operating_margin', ['snapshot_date', 'symbol'], (q) => q.gte('snapshot_date', dayOf(since(NIGHTLY_DAYS * 2))).lte('snapshot_date', dayOf(until))),
    all<NonNullable<StoredFactors['funds']>[number]>('investor_filings', 'manager_id,period_end,filing_date,fetched_at,positions', ['period_end', 'manager_id'], (q) => q.gte('period_end', oldestCountingPeriod(now))),
    all<NonNullable<StoredFactors['insiders']>[number]>('company_facts', 'symbol,as_of,read_at,value', ['symbol'], (q) => q.eq('fact', 'insiders').lte('read_at', until)),
    all<NonNullable<StoredFactors['research']>[number]>('emerging_winner_predictions', 'symbol,predicted_at,market_cap:payload->market_cap,domains:payload->domains,contract_search:payload->>contract_search', ['predicted_at', 'symbol'], (q) => q.in('symbol', symbols).gte('predicted_at', since(FACT_DAYS * 2)).lte('predicted_at', until)),
    all<NonNullable<StoredFactors['news']>[number]>('ticker_news_map', 'ticker,published_at,created_at,sentiment_score', ['published_at', 'id'], (q) => q.gte('published_at', since(NEWS_DAYS)).lte('published_at', until)),
    all<NonNullable<StoredFactors['industries']>[number]>('reference_stocks', 'symbol,industry', ['symbol'], (q) => q.in('symbol', symbols)),
    storedCloses(),
    storedSessions(),
  ]);
  return { symbols, scores, company, funds, insiders, research, sessions: series, news, industries, closes };
}
