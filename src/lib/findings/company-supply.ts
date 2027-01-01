import { isOldRecord, recordSlug } from './holding-links';
import { companySupply, supplySymbol, type SupplyRecord } from './supply-records';

/**
 * A company's own suppliers and customers, for its page (company-page-supply-v3.html). Read on the server from the
 * checked records in the build. An empty side means Lyra holds no record, never that there is nobody there.
 */

/** A name a record gives to part of a company, and the company it is part of. */
const PART_OF: Record<string, string> = { 'Amazon Web Services': 'Amazon', Google: 'Alphabet', 'Pratt & Whitney': 'RTX', Raytheon: 'RTX' };
export const partOf = (name: string): string | undefined => (Object.hasOwn(PART_OF, name) ? PART_OF[name] : undefined);

export interface CompanySides {
  suppliers: SupplyRecord[];
  customers: SupplyRecord[];
}

/** The newest record of each pair of companies, newest first. */
function newestOfEach(records: readonly SupplyRecord[]): SupplyRecord[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    const pair = recordSlug(record);
    return seen.has(pair) ? false : Boolean(seen.add(pair));
  });
}

export function companySides(symbol: string, day: string): CompanySides {
  const { supplies, suppliedBy } = companySupply(symbol, day);
  return { suppliers: newestOfEach(suppliedBy), customers: newestOfEach(supplies) };
}

/** The company's short name, as its records write it: "Amazon" before "Amazon.com, Inc.". */
export function nameInRecords({ suppliers, customers }: CompanySides): string | undefined {
  const names = [...suppliers.map(({ customer }) => customer), ...customers.map(({ supplier }) => supplier)];
  return names.find((name) => !partOf(name)) ?? (names[0] ? partOf(names[0]) : undefined);
}

export const companyRecordHref = (symbol: string, record: Pick<SupplyRecord, 'supplier' | 'customer'>): string =>
  `/tickers/${encodeURIComponent(symbol)}/supply/${recordSlug(record)}`;

export interface CompanyRecord {
  record: SupplyRecord;
  /** Both companies, a part under the name of the company it belongs to: "Amazon to Anthropic". */
  title: string;
  /** Over three years since it was published. */
  old: boolean;
  /** The company at the other end, when it has a ticker Lyra knows. */
  other: { name: string; symbol: string } | null;
  /** The names in the record that are part of a bigger company. */
  parts: { name: string; of: string }[];
}

/** One of a company's own records by its place in the address. Undefined for a record of two other companies. */
export function companyRecord(symbol: string, slug: string, day: string): CompanyRecord | undefined {
  const { suppliers, customers } = companySides(symbol, day);
  const isIt = (record: SupplyRecord) => recordSlug(record) === slug;
  const supplier = suppliers.find(isIt);
  const record = supplier ?? customers.find(isIt);
  if (!record) return undefined;
  const name = supplier ? record.supplier : record.customer;
  const ticker = supplySymbol(name);
  return {
    record,
    title: [record.supplier, record.customer].map((each) => partOf(each) ?? each).join(' to '),
    old: isOldRecord(record.published, day),
    other: ticker ? { name, symbol: ticker } : null,
    parts: [record.supplier, record.customer].flatMap((each) => {
      const of = partOf(each);
      return of ? [{ name: each, of }] : [];
    }),
  };
}
