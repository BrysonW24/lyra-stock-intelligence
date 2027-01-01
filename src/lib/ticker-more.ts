import type { FundamentalsRead } from '@/lib/fundamentals-live';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import { formatMarketCap } from '@/lib/format';
import { localDayIso, writtenDay } from '@/lib/local-day';
import { sourceName } from '@/lib/price-context';

/**
 * The More about screen (/tickers/[symbol]/more): which panels exist, and which are open. Open panels
 * are named in the address (?open=figures,insider), so the server draws, and reads data for, only what
 * is open; nothing is open when the screen loads. Pure, so it is tested without a page.
 */
export const MORE_PANELS = ['earnings', 'figures', 'insider', 'research', 'read', 'metrics', 'chart', 'prices', 'outcomes'] as const;
export type MorePanel = (typeof MORE_PANELS)[number];

/** The panels the address names, in the screen's own order, each once; unknown words are dropped. */
export function openPanels(param: string | undefined, view?: string): MorePanel[] {
  const named = new Set((param ?? '').split(',').map((word) => word.trim().toLowerCase()));
  // "Full setup" links land with the chart open and every study on.
  if (view === 'setup') named.add('chart');
  return MORE_PANELS.filter((id) => named.has(id));
}

/** The address a row links to: this panel opened if it was shut, shut if it was open. */
export function moreHref(symbol: string, open: readonly MorePanel[], toggle: MorePanel, view?: string): string {
  const next = open.includes(toggle) ? open.filter((id) => id !== toggle) : [...open, toggle];
  const params = new URLSearchParams();
  if (next.length > 0) params.set('open', MORE_PANELS.filter((id) => next.includes(id)).join(','));
  // The full-setup link opens the chart by itself, so shutting the chart ends that view; otherwise it could never be shut.
  const keepView = view && !(toggle === 'chart' && open.includes('chart'));
  if (keepView) params.set('view', view);
  const query = params.toString();
  return `/tickers/${encodeURIComponent(symbol)}/more${query ? `?${query}` : ''}`;
}

/** "One of these did not load." / "Two of these did not load." */
export function didNotLoadHeadline(count: number): string {
  const words = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];
  return `${words[count] ?? String(count)} of these did not load.`;
}

/** The line under "Company figures", as the render draws it, with whose figures they are: "Market cap $4.45T · P/E 52.3x · Finnhub". */
export function figuresLine(read: FundamentalsRead | null): string {
  if (read?.status === 'unavailable') return 'Did not load';
  if (read?.status === 'none') return 'None stored yet';
  if (read?.status === 'old') return `Too old to show, from ${writtenDay(read.day)}`;
  // No database, so no nightly read: what the row opens to is read from SEC there and then.
  if (read?.status === 'no_database') return 'Yearly accounts from SEC, for US-listed companies';
  if (read?.status !== 'ok') return 'Reported figures, from the nightly read';
  const { marketCapBillions, pe, source } = read.fundamentals;
  const parts = [
    marketCapBillions !== null ? `Market cap ${formatMarketCap(marketCapBillions)}` : null,
    // A P/E only means something while the company earns; a loss leaves it off the line (the panel says why).
    pe !== null && pe > 0 ? `P/E ${pe.toFixed(1)}x` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? [...parts, ...(source ? [sourceName(source.name)] : [])].join(' · ') : 'Reported figures, from the nightly read';
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The Sydney day a read was made: "24 Dec 2026". Empty when it cannot be read. */
export const readDay = (iso: string) => (Number.isFinite(Date.parse(iso)) ? writtenDay(localDayIso(new Date(iso))) : '');

/**
 * The line under "Insider trades". `dated` ends the 90 days on the Sydney day the trades were read, however long ago:
 * "2 sales in the 90 days to 24 Dec 2026". Without it the line says "in the last 90 days", for a caller that prints
 * the day of the read beside it.
 */
export function insiderLine(read: InsiderFilingsRead | null, { dated = false }: { dated?: boolean } = {}): string {
  if (!read) return 'Insider purchases and sales in the last 90 days';
  if (read.status === 'unavailable') return 'Did not load';
  if (read.status === 'not-us') return 'Form 4 only covers US filings';
  if (read.status === 'unclear') return 'Lyra couldn’t match this ticker to a single SEC record';
  const span = dated && readDay(read.predictedAt) ? `the 90 days to ${readDay(read.predictedAt)}` : 'the last 90 days';
  const said = insiderTradeCount(read);
  if (read.notRead === undefined) {
    const result = said ? `${said} in ${span}` : 'No trades in the filings checked';
    return `${result} · Coverage unknown`;
  }
  if (read.notRead) {
    const summary = said ? `${said} found in ${span}` : `Incomplete history for ${span}`;
    return `${summary}. Lyra did not check ${count(read.notRead, 'Form 4 filing', 'Form 4 filings')}`;
  }
  return said ? `${said} in ${span}` : `No purchases or sales found in ${span}`;
}

/** Count reported purchases and sales, leaving out directions with no observed trades. */
export function insiderTradeCount(read: Extract<InsiderFilingsRead, { status: 'available' }>): string {
  const trades = read.filings.flatMap((filing) => filing.transactions);
  const bought = trades.filter((trade) => trade.side === 'buy').length;
  const sold = trades.length - bought;
  return [bought > 0 ? count(bought, 'purchase', 'purchases') : null, sold > 0 ? count(sold, 'sale', 'sales') : null].filter(Boolean).join(' and ');
}
