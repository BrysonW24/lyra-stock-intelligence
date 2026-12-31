/**
 * How many of the labelled SEC filings Lyra reads as the filing says, by form.
 *
 * The labels (workers/filing_compare/labels.json) were made by a lane that built none of these readers. The filings are
 * what fifty.py saved. Everything here goes through the readers the app and its jobs use; nothing is read a second way.
 * A question Lyra does not answer anywhere (the passage that changed, a clock time) is left out, never counted as right.
 */
import { filingIndex } from '@/lib/sec/filing-index';
import { readForm4FromSec } from '@/lib/sec/form4';
import { knownBy, parseCompanyFacts, type CompanyFacts } from '@/lib/sec/parse';
import { quarterlyFigures } from '@/lib/sec/quarters';

export interface Line {
  table: string;
  trade_date: string;
  transaction_code: string;
  acquired_or_disposed: string;
  shares: string;
  price: string;
}

export interface Label {
  id: number;
  accession: string;
  form: string;
  filed_on: string;
  period: string;
  amends_accession?: string;
  currency?: string;
  figures_are_in?: string;
  revenue?: string;
  revenue_year_earlier?: string;
  net_income?: string;
  net_income_year_earlier?: string;
  item_numbers?: string[];
  number_of_lines?: string;
  total_value?: string;
  largest_holding?: string;
  amendment_type?: string;
  lines?: Line[];
}

interface ListRow { accession: string; form: string; filed: string; period: string; accepted_at: string; document: string; items: string }

export interface Saved extends ListRow {
  id: number;
  cik: number;
  original?: ListRow;
  lyra_reads?: { error: string } | { lines: number; total_usd: number; largest: { name: string; kind: string; value_usd: number }; amendment_type: string | null };
}

export interface Files {
  /** The filing's own document. */
  document: string;
  /** For a 4/A, the form it corrects. */
  original?: string;
  facts?: CompanyFacts;
}

export interface Check { id: number; form: string; field: string; said: string; lyra: string; right: boolean }

/** From the labeller's notes, not its fields: this filing prints thousands of dollars, and that one's largest line is a put. */
const PRINTED_IN_THOUSANDS = new Set([42]);
const LARGEST_IS_A_PUT = new Set([41]);

const DAY_MS = 86_400_000;
const SCALE: Record<string, number> = { units: 1, thousands: 1e3, millions: 1e6, billions: 1e9 };
const plain = (value: string | undefined) => (value && /^-?[\d,]+(\.\d+)?$/.test(value) ? Number(value.replace(/,/g, '')) : null);
const shown = (value: unknown) => (value === null || value === undefined ? 'not shown' : String(value));

const listOf = (rows: ListRow[]) => ({ filings: { files: [], recent: {
  form: rows.map((row) => row.form), filingDate: rows.map((row) => row.filed), accessionNumber: rows.map((row) => row.accession),
  primaryDocument: rows.map((row) => row.document), reportDate: rows.map((row) => row.period),
  acceptanceDateTime: rows.map((row) => row.accepted_at), items: rows.map((row) => row.items),
} } });

/** A report's sales and net income, now and a year before, in dollars; null where Lyra shows none. */
function figuresOf(label: Label, facts: CompanyFacts) {
  const nowMs = Date.parse(label.filed_on) + DAY_MS;
  if (label.form.startsWith('10-Q')) {
    const quarters = quarterlyFigures(knownBy(facts, nowMs));
    const at = (low: number, high: number) => quarters.find(({ periodEnd }) => {
      const gap = (Date.parse(label.period) - Date.parse(periodEnd)) / DAY_MS;
      return gap >= low && gap <= high;
    });
    const [now, before] = [at(0, 0), at(350, 380)];
    return { revenue: now?.sales?.value ?? null, revenueBefore: before?.sales?.value ?? null, netIncome: now?.netIncome?.value ?? null, netIncomeBefore: before?.netIncome?.value ?? null };
  }
  const year = parseCompanyFacts(facts, nowMs);
  if (!year || year.periodEnd !== label.period) return { revenue: null, revenueBefore: null, netIncome: null, netIncomeBefore: undefined };
  // Only the growth is kept for the year before, so the year before is worked back from it.
  const revenueBefore = year.revenue !== null && year.revenueGrowth !== null ? Math.round(year.revenue / (1 + year.revenueGrowth / 100)) : null;
  return { revenue: year.revenue, revenueBefore, netIncome: year.netIncome, netIncomeBefore: undefined };
}

/** What the company page would hold with only this form, and the one it corrects, on SEC's list. */
async function insiderRead(saved: Saved, files: Files) {
  // The list names a company by ticker and the reader keeps one answer for each, so each filing gets a ticker of its own.
  const ticker = `Q${String.fromCharCode(65 + Math.floor(saved.id / 26), 65 + (saved.id % 26))}`;
  // The form that was corrected is put a day before, so both are inside the 90 days the page covers.
  const dayBefore = new Date(Date.parse(saved.filed) - DAY_MS).toISOString().slice(0, 10);
  const rows = [saved, ...(saved.original ? [{ ...saved.original, filed: dayBefore }] : [])];
  const bare = saved.accession.replace(/-/g, '');
  return readForm4FromSec(ticker, { nowMs: Date.parse(saved.filed) + DAY_MS, spacingMs: 0, budgetMs: 15_000, fetchImpl: (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('company_tickers.json')) return Response.json({ 0: { ticker, cik_str: saved.cik } });
    if (url.includes('/submissions/')) return Response.json({ cik: saved.cik, tickers: [ticker], ...listOf(rows) });
    return new Response(url.includes(bare) ? files.document : files.original ?? '');
  }) as typeof fetch });
}

export async function scoreFiling(label: Label, saved: Saved, files: Files): Promise<Check[]> {
  const out: Check[] = [];
  const add = (field: string, said: string, lyra: string, right = said === lyra) => void out.push({ id: label.id, form: label.form, field, said, lyra, right });
  const base = label.form.replace(/\/A$/, '');

  if (['10-Q', '10-K', '20-F', '8-K'].includes(base)) {
    const index = filingIndex(listOf([saved, ...(saved.original ? [saved.original] : [])]), Date.parse(label.filed_on) + DAY_MS);
    const found = index.find(({ accession }) => accession === label.accession);
    if (base === '8-K') add('a results announcement', String(label.item_numbers?.includes('2.02') ?? false), String(found !== undefined));
    else {
      add('filing day and period', `${label.filed_on} ${label.period}`, found ? `${found.filed} ${found.period}` : 'not listed');
      if (label.form.endsWith('/A')) add('the report it amends', label.amends_accession ?? 'not stated', found?.amends ?? 'not tied');
    }
  }

  const scale = SCALE[label.figures_are_in ?? ''];
  if (files.facts && scale) {
    const lyra = figuresOf(label, files.facts);
    for (const [field, said, value] of [
      ['revenue', label.revenue, lyra.revenue], ['revenue a year earlier', label.revenue_year_earlier, lyra.revenueBefore],
      ['net income', label.net_income, lyra.netIncome], ['net income a year earlier', label.net_income_year_earlier, lyra.netIncomeBefore],
    ] as const) {
      const printed = plain(said);
      if (printed === null || value === undefined) continue;
      // Lyra converts no currency: for a company that reports in another, showing nothing is the right answer.
      if (label.currency !== 'USD') add(field, `${said} in ${label.currency}: not to be shown in dollars`, shown(value), value === null);
      else add(field, shown(Math.round(printed * scale)), shown(value), value !== null && Math.abs(value - printed * scale) < scale * 0.0051);
    }
  }

  if (base === '4') {
    const read = await insiderRead(saved, files);
    const filings = read.status === 'available' ? read.filings : [];
    const trades = filings.flatMap(({ transactions }) => transactions);
    const other = read.status === 'available' ? read.other ?? [] : [];
    const shares = (label.lines ?? []).filter(({ table, transaction_code: code }) => table === 'I' && /^[A-Z]$/.test(code));
    if (label.form === '4/A') {
      const corrects = shares.length > 0;
      add('the first form’s trades', corrects ? 'held back' : 'kept', read.status !== 'available' ? read.status : trades.length + other.length ? 'kept' : 'held back');
    } else {
      const words = (side: string, day: string | null, count: number | null, price: number | null) => `${side} ${count} at ${price?.toFixed(2)} on ${day}`;
      const said = shares.filter(({ transaction_code: code }) => code === 'P' || code === 'S');
      add('purchases and sales', said.map((line) => words(line.transaction_code === 'P' ? 'buy' : 'sell', line.trade_date, plain(line.shares), plain(line.price))).join('; ') || 'none',
        trades.map((trade) => words(trade.side, trade.date, trade.shares, trade.price_usd)).join('; ') || (read.status === 'available' ? 'none' : read.status));
      const rest = shares.filter((line) => !said.includes(line));
      add('other codes', rest.map((line) => `${line.transaction_code} ${line.acquired_or_disposed === 'A' ? 'in' : 'out'} ${plain(line.shares)} on ${line.trade_date}`).join('; ') || 'none',
        other.map((line) => `${line.code} ${line.direction} ${line.shares} on ${line.date}`).join('; ') || (read.status === 'available' ? 'none' : read.status));
    }
  }

  if (base === '13F-HR') {
    const read = saved.lyra_reads;
    if (!read || 'error' in read) {
      add('the holdings', 'readable', `refused (${read ? read.error : 'not read'})`);
      return out;
    }
    const dollars = (value: string | undefined) => (plain(value) ?? NaN) * (PRINTED_IN_THOUSANDS.has(label.id) ? 1000 : 1);
    const [name = '', ...rest] = (label.largest_holding ?? '').split(', ');
    add('number of lines', shown(plain(label.number_of_lines)), shown(read.lines));
    add('total value', shown(dollars(label.total_value)), shown(read.total_usd));
    add('largest line', `${name.toUpperCase()} ${LARGEST_IS_A_PUT.has(label.id) ? 'put' : 'shares'} ${dollars(rest.at(-1))}`, `${read.largest.name.toUpperCase()} ${read.largest.kind} ${read.largest.value_usd}`);
    const kinds: Record<string, string> = { restatement: 'RESTATEMENT', 'adds new holdings': 'NEW HOLDINGS', 'not an amendment': 'none' };
    add('kind of amendment', kinds[label.amendment_type ?? ''] ?? shown(label.amendment_type), read.amendment_type ?? 'none');
  }
  return out;
}

export interface FormScore { form: string; filings: number; allRight: number; checks: number; right: number }

export function byForm(checks: Check[]): FormScore[] {
  return [...new Set(checks.map(({ form }) => form))].map((form) => {
    const mine = checks.filter((check) => check.form === form);
    const ids = [...new Set(mine.map(({ id }) => id))];
    return { form, filings: ids.length, allRight: ids.filter((id) => mine.every((check) => check.id !== id || check.right)).length, checks: mine.length, right: mine.filter(({ right }) => right).length };
  });
}
