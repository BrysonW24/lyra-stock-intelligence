/** One item inside a morning edition. Filing day controls freshness. The two quarter ends
 * describe the observation. None of these dates is a trade date. */
import { edgarFilingUrl, shareChangePct, type FilingRow } from '@/lib/investor-filings';
import { sectorOf, SECTOR_CREDIT } from '@/lib/market/sectors';
import { mayName } from '@/lib/small-names';
import { getInvestors } from '@/lib/world-radar';
import { escapeHtml } from '@/lib/notifications/telegram-templates';
import { day, link, stamp, valid, type Inputs } from './briefing-edition';

type Kind = 'new' | 'increase' | 'exit' | 'rotation' | 'accumulation';
type Action = 'new' | 'increase' | 'exit' | 'reduce';
type Holding = NonNullable<FilingRow['positions']>[number];
interface Change {
  row: FilingRow;
  p: Holding;
  symbol: string;
  action: Action;
  weight: number;
  pct: number | null;
  firm: string;
  manager: string;
  url: string;
  prior: string;
  fresh: boolean;
}
interface Item {
  kind: Kind;
  text: string;
  evidence: Change[];
  priority: number;
  keys: string[];
}

function previousEnd(end: string): string | null {
  if (!/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(end)) return null;
  const d = new Date(end);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 0)).toISOString().slice(0, 10);
}

const number = (n: number) => n.toLocaleString('en-US');
const weight = (n: number) => n.toFixed(1) + '%';
const positive = (c: Change) => c.action === 'new' || c.action === 'increase';
const bookKey = (c: Change) => 'fund/' + c.row.manager_id + '/' + c.row.period_end;
const managerName = (c: Change) => c.firm === c.manager ? c.firm : c.firm + ' (' + c.manager + ')';
const size = (c: Change) => c.action === 'exit' ? c.p.prev_shares! : c.p.shares!;
const order = (a: Change, b: Change) => b.weight - a.weight || a.symbol.localeCompare(b.symbol);

// The comparison is certified by the importer. An old top-15 row cannot establish absence.
// A changed count by itself may be a split. For increases and reductions require a material
// change in the same direction in portfolio weight, too. Never infer transaction proceeds.
function checked(p: Holding, row: FilingRow, before: string): Action | null {
  if (!p || !p.comparison_verified || p.previous_period_end !== before || p.previous_accession === row.accession ||
      !edgarFilingUrl(row.cik, p.previous_accession) || !p.symbol || !valid(p.symbol) || p.share_class ||
      !/^[A-Z0-9]{9}$/.test(p.cusip)) return null;
  const { shares: n, prev_shares: old, weight_pct: w, prev_weight_pct: prev } = p;
  if (n == null || old == null || !Number.isSafeInteger(n) || !Number.isSafeInteger(old) || n < 0 || old < 0 ||
      w == null || prev == null || ![w, prev].every(v => Number.isFinite(v) && v >= 0 && v <= 100)) return null;
  if (p.action === 'new' && old === 0 && prev === 0 && n > 0 && w >= 0.5) return 'new';
  if (p.action === 'exit' && n === 0 && w === 0 && old > 0 && prev >= 0.5) return 'exit';
  if (!n || !old || !w || !prev || Math.max(w, prev) < 0.5 || shareChangePct(n, old) === null) return null;
  if (p.action === 'increase' && n >= old * 1.1 && w - prev >= 0.1) return 'increase';
  if (p.action === 'reduce' && n <= old * 0.9 && prev - w >= 0.1) return 'reduce';
  return null;
}

function changes(input: Inputs, ms: number, allowed: (symbol: string) => boolean): Change[] {
  const named = mayName([...(input.holdings ?? []), ...(input.watched ?? []).map(w => w.symbol)]);
  const today = new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const latest = new Map<string, FilingRow>();
  for (const row of input.funds ?? []) {
    if (!row || row.filing_date > today || !previousEnd(row.period_end)) continue;
    const prior = latest.get(row.manager_id);
    if (!prior || row.period_end > prior.period_end || (row.period_end === prior.period_end && row.filing_date > prior.filing_date)) latest.set(row.manager_id, row);
  }
  const out: Change[] = [];
  for (const row of latest.values()) {
    const roster = getInvestors().find(i => i.id === row.manager_id);
    const url = edgarFilingUrl(row.cik, row.accession);
    const before = previousEnd(row.period_end)!;
    if (!roster?.cik || Number(row.cik) !== roster.cik || !url || row.form !== '13F-HR' ||
        !/^\d{4}-\d\d-\d\d$/.test(row.filing_date) || !Number.isFinite(Date.parse(row.filing_date)) ||
        new Date(row.filing_date).toISOString().slice(0, 10) !== row.filing_date ||
        row.period_end >= row.filing_date || Date.parse(today) - Date.parse(row.period_end) > 100 * day ||
        !Array.isArray(row.positions)) continue;
    const fresh = Date.parse(today) - Date.parse(row.filing_date) < 3 * day;
    const seen = new Set<string>();
    for (const p of row.positions) {
      const action = checked(p, row, before);
      if (!action || !p.symbol || !allowed(p.symbol) || !named(p.symbol) || seen.has(p.cusip)) continue;
      seen.add(p.cusip);
      out.push({ row, p, symbol: p.symbol, action, weight: action === 'exit' ? p.prev_weight_pct! : p.weight_pct!,
        pct: shareChangePct(p.shares, p.prev_shares), firm: roster.firm, manager: roster.name, url,
        prior: edgarFilingUrl(row.cik, p.previous_accession)!, fresh });
    }
  }
  return out.sort(order);
}

// Editorial thresholds are selection rules, never a change to a stock score. Give a
// manager at most one appearance per quarter and a shared move one key per security.
export function fundCandidates(input: Inputs, ms: number, allowed: (symbol: string) => boolean): Item[] {
  const list = changes(input, ms, allowed);
  const candidates: Item[] = [];
  const watched = new Set([...(input.holdings ?? []), ...(input.watched ?? []).map(w => w.symbol)]);
  function add(kind: Kind, text: string, evidence: Change[], score: number) {
    const first = evidence[0]!;
    const keys = [...new Set(evidence.map(bookKey))];
    if (kind === 'accumulation') keys.push('fund/shared/' + first.row.period_end + '/' + first.p.cusip);
    if (keys.some(k => input.previous.has(k))) return;
    const priority = score + (evidence.some(x => watched.has(x.symbol)) ? 100 : 0);
    candidates.push({ kind, text, evidence, priority, keys });
  }
  for (const c of list) {
    if (!c.fresh) continue;
    const owner = managerName(c);
    if (c.action === 'new' && c.weight >= 1) {
      add('new', owner + ' newly reported ' + number(size(c)) + ' ' + c.symbol + ' shares, ' + weight(c.weight) + ' of its disclosed share value.', [c], c.weight);
    }
    if (c.action === 'increase' && c.p.shares! >= c.p.prev_shares! * 1.25 && c.weight >= 1) {
      add('increase', owner + ' reported ' + c.pct + '% more ' + c.symbol + ' shares, up from ' + number(c.p.prev_shares!) + ' to ' + number(size(c)) + '.', [c], c.weight);
    }
    if (c.action === 'exit') {
      const other = list.find(x => x.row === c.row && x.action === 'exit' && x.symbol !== c.symbol &&
        sectorOf(c.symbol)?.id && sectorOf(x.symbol)?.id === sectorOf(c.symbol)?.id);
      if (other && c.weight + other.weight <= 100) {
        add('exit', owner + ' no longer listed ' + c.symbol + ' or ' + other.symbol + '. Together they accounted for ' +
          number(size(c) + size(other)) + ' shares and ' + weight(c.weight + other.weight) + ' of its prior disclosed share value.', [c, other], 12 + c.weight + other.weight);
      }
      add('exit', owner + ' no longer listed ' + c.symbol + '. Previously ' + number(size(c)) + ' shares, ' + weight(c.weight) + ' of disclosed share value.', [c], c.weight);
    }
    if (!positive(c)) continue;
    const together = list.find(x => x.row.manager_id !== c.row.manager_id && x.row.period_end === c.row.period_end &&
      x.p.cusip === c.p.cusip && x.symbol === c.symbol && positive(x));
    if (together) {
      add('accumulation', c.firm + ' and ' + together.firm + ' both reported more ' + c.symbol + ' shares, reaching ' +
        number(size(c)) + ' and ' + number(size(together)) + ' respectively.', [c, together], 15 + Math.min(c.weight, together.weight));
    }
    const up = sectorOf(c.symbol);
    if (!up || c.weight < 1) continue;
    const down = list.find(x => x.row === c.row && !positive(x) && x.weight >= 1 && sectorOf(x.symbol) && sectorOf(x.symbol)?.id !== up.id);
    if (down) {
      const less = sectorOf(down.symbol)!;
      add('rotation', owner + ' reported more ' + c.symbol + ' shares (' + up.name + ') and ' +
        (down.action === 'exit' ? 'no longer listed ' : 'fewer shares of ') + down.symbol + ' (' + less.name + ').',
        [c, down], 5 + Math.min(c.weight, down.weight));
    }
  }
  return candidates.sort((a, b) => b.priority - a.priority || a.text.localeCompare(b.text));
}

export function morningFundMove(input: Inputs, ms: number, allowed: (symbol: string) => boolean) {
  const item = fundCandidates(input, ms, allowed)[0];
  if (!item) return null;
  const c = item.evidence[0]!;
  const sources = item.kind === 'accumulation'
    ? item.evidence.map(x => link(x.url, stamp(x.row.filing_date))).join(' / ')
    : link(c.url, stamp(c.row.filing_date));
  const dates = link(c.prior, stamp(c.p.previous_period_end!)) + ' → ' + stamp(c.row.period_end);
  const credit = item.kind === 'rotation' ? '\n' + link(SECTOR_CREDIT.licenceUrl, SECTOR_CREDIT.words) : '';
  const html = escapeHtml(item.text) + '\n' + dates + ' · SEC filed ' + sources + '. Trade dates unknown.' + credit;
  return { html, keys: item.keys, manager: c.row.manager_id };
}
