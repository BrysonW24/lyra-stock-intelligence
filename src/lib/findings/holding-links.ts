import type { SupplyStage } from './supply-stage';
import type { SupplyRecord } from './supply-records';

/**
 * Which of a reader's holdings are linked by a checked supply record (holdings-share-suppliers-v3.html): several that
 * supply one customer, and one that supplies another. Pure, and worked out in the browser: the page sends every record
 * and the reader's tickers never leave it.
 */

/** What a list of links needs of a record. The record itself is read on its own page. */
export type LinkRecord = Pick<SupplyRecord, 'supplier' | 'customer' | 'customerSymbol' | 'short'> & { supplierSymbol: string; stage?: SupplyStage };

const plain = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** A record's place in an address: "tsmc-to-apple". */
export const recordSlug = ({ supplier, customer }: Pick<SupplyRecord, 'supplier' | 'customer'>): string => `${plain(supplier)}-to-${plain(customer)}`;
export const LINKED_HREF = '/portfolio/linked';
export const recordHref = (record: Pick<SupplyRecord, 'supplier' | 'customer'>): string => `${LINKED_HREF}/${recordSlug(record)}`;

/** The records a holding could be the supplier in, the newest of each pair of companies, as given: newest first. */
export function linkRecords(records: readonly SupplyRecord[]): LinkRecord[] {
  const seen = new Set<string>();
  return records.flatMap(({ supplier, supplierSymbol, customer, customerSymbol, short, stage }) => {
    const pair = recordSlug({ supplier, customer });
    if (!supplierSymbol || seen.has(pair)) return [];
    seen.add(pair);
    return [{ supplier, supplierSymbol, customer, customerSymbol, short, ...(stage ? { stage } : {}) }];
  });
}

export interface SharedCustomer {
  name: string;
  symbol: string | null;
  /** One record for each holding that supplies it, the newest. */
  from: LinkRecord[];
}

export interface HoldingLinks {
  shared: SharedCustomer[];
  supplies: LinkRecord[];
}

/** The ticker a holding's records are kept under: Alphabet's two classes of share are one company. */
export const recordSymbol = (symbol: string): string => (symbol.toUpperCase() === 'GOOG' ? 'GOOGL' : symbol.toUpperCase());

const customerKey = ({ customer, customerSymbol }: Pick<LinkRecord, 'customer' | 'customerSymbol'>) => customerSymbol ?? customer;

export function holdingLinks(symbols: readonly string[], records: readonly LinkRecord[]): HoldingLinks {
  const held = new Set(symbols.map(recordSymbol));
  const ours = records.filter(({ supplierSymbol, customerSymbol }) => held.has(supplierSymbol) && supplierSymbol !== customerSymbol);
  const customers = new Map<string, LinkRecord[]>();
  for (const record of ours) {
    const from = customers.get(customerKey(record)) ?? [];
    if (!from.some(({ supplierSymbol }) => supplierSymbol === record.supplierSymbol)) customers.set(customerKey(record), [...from, record]);
  }
  const shared = [...customers.values()]
    .filter((from) => from.length > 1)
    // A part of a company counts as that company, whose own name is the shorter of the two.
    .map((from) => ({ name: from.map(({ customer }) => customer).sort((a, b) => a.length - b.length)[0]!, symbol: from[0]!.customerSymbol, from }))
    .sort((a, b) => b.from.length - a.from.length || a.name.localeCompare(b.name));
  const pairs = new Set<string>();
  const supplies = ours.filter(({ supplierSymbol, customerSymbol }) => {
    const pair = `${supplierSymbol}>${customerSymbol}`;
    if (!customerSymbol || !held.has(customerSymbol) || pairs.has(pair)) return false;
    return Boolean(pairs.add(pair));
  });
  return { shared, supplies };
}

/** The way in's second line, on Portfolio. */
export function linksLine({ shared, supplies }: HoldingLinks): string {
  const [first] = shared;
  if (first) return `${first.from.length} lead to ${first.name}`;
  if (supplies.length) return supplies.length === 1 ? '1 link between two holdings' : `${supplies.length} links between holdings`;
  return 'No links found in the records';
}

/** Over three years between a record's day and today, both YYYY-MM-DD. */
export const isOldRecord = (published: string, day: string): boolean => `${Number(published.slice(0, 4)) + 3}${published.slice(4)}` < day;
