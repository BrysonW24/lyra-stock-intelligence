import checks from '@/lib/generated/theme-checks.json';
import leadReports from '@/lib/generated/chain-reports.json';
import moreReports from '@/lib/generated/chain-more-reports.json';
import { isSupplyStage, type SupplyStage } from './supply-stage';

/**
 * Who supplied whom, read by company instead of by link of a chain. Every row is one dated record of a named supplier
 * and a named customer. Companies that only share a link never appear here.
 */
export interface SupplyRecord {
  /** The link of a chain the record sits at. */
  link: string;
  supplier: string;
  customer: string;
  /** What was supplied, in the record's own words. */
  product: string;
  /** Left out where the source does not say how far the supply got. */
  stage?: SupplyStage;
  period?: string;
  /** True where the source was read for a period and gives none. */
  noPeriod?: boolean;
  publisher: string;
  published: string;
  url: string;
  finding: string;
  /** What the record does not show. */
  limit: string;
}

/** Three supplies whose source is a theme's own dated check, each tied to the one link that source describes. */
export const NAMED_EXAMPLES: Record<string, { source: string; supplier: string; customer: string; product: string; basis: string; limit: string; stage?: SupplyStage }> = {
  'semi-foundries': {
    source: 'agi-infrastructure', supplier: 'TSMC', customer: 'NVIDIA', product: 'Vera Rubin chips', basis: 'NVIDIA says its Vera Rubin chips use TSMC manufacturing.',
    limit: 'A change of foundry for a later chip would break this link for that design.',
  },
  'agi-advanced-packaging': {
    source: 'semiconductors', supplier: 'Amkor', customer: 'NVIDIA', product: 'Advanced packaging', stage: 'agreed', basis: 'NVIDIA reported agreements to expand advanced packaging at Amkor.',
    limit: 'A delay at a new plant could push back deliveries.',
  },
  'semi-packaging-test': {
    source: 'semiconductors', supplier: 'Amkor', customer: 'NVIDIA', product: 'Packaging', stage: 'agreed', basis: 'NVIDIA reported agreements for packaging in Arizona and South Korea.',
    limit: 'Reserved capacity can go unused if orders shift to another site.',
  },
};

/**
 * The listed company behind a name in a record, by ticker. A part of a company counts as that company. Left out: a
 * name with no US listing, and a part with its own listing or other owners (GE Vernova T&D India, Hitachi Energy India,
 * GE Hitachi), whose records are not the parent's.
 */
const SYMBOL_OF: Record<string, string> = {
  AMD: 'AMD', ASML: 'ASML', AeroVironment: 'AVAV', 'Air Products': 'APD', Albemarle: 'ALB', Amazon: 'AMZN', 'Amazon Web Services': 'AMZN',
  Amkor: 'AMKR', Apple: 'AAPL', Boeing: 'BA', Cameco: 'CCJ', 'Centrus Energy': 'LEU', Constellation: 'CEG', CoreWeave: 'CRWV', Corning: 'GLW',
  Dell: 'DELL', 'GE Vernova': 'GEV', 'GXO Logistics': 'GXO', Globalstar: 'GSAT', Google: 'GOOGL', Intel: 'INTC', IonQ: 'IONQ',
  'Lockheed Martin': 'LMT', 'MP Materials': 'MP', Marvell: 'MRVL', Medtronic: 'MDT', Meta: 'META', Microsoft: 'MSFT', NVIDIA: 'NVDA',
  Oracle: 'ORCL', Ouster: 'OUST', Planet: 'PL', 'Pratt & Whitney': 'RTX', Raytheon: 'RTX', 'Rocket Lab': 'RKLB', Synopsys: 'SNPS', TSMC: 'TSM',
  Telos: 'TLS', onsemi: 'ON',
};

/** The ticker behind a name in a record, or null when Lyra ties it to none. */
export function supplySymbol(name: string): string | null {
  return Object.hasOwn(SYMBOL_OF, name) ? SYMBOL_OF[name]! : null;
}

type Report = { id: string; supplier?: string; customer?: string; product?: string; stage?: string; period?: string; noPeriod?: boolean; publisher: string; published: string; url: string; finding: string; limit: string };

function fromReport(report: Report): SupplyRecord[] {
  const { id, supplier, customer, product, stage, period, noPeriod, publisher, published, url, finding, limit } = report;
  // A partnership with no sale, or a contract whose source names no buyer, is not a supply from one company to another.
  if (!supplier || !customer || !product) return [];
  return [{ link: id, supplier, customer, product, ...(isSupplyStage(stage) ? { stage } : {}), ...(period ? { period } : {}), ...(noPeriod ? { noPeriod } : {}), publisher, published, url, finding, limit }];
}

function fromExamples(day: string): SupplyRecord[] {
  return Object.entries(NAMED_EXAMPLES).flatMap(([link, { source, supplier, customer, product, basis, limit, stage }]) => {
    const check = checks.find((item) => item.slug === source);
    if (!check || day < check.checked) return [];
    return [{ link, supplier, customer, product, ...(stage ? { stage } : {}), publisher: check.publisher, published: check.published, url: check.url, finding: basis, limit }];
  });
}

const newestFirst = (a: SupplyRecord, b: SupplyRecord) => b.published.localeCompare(a.published);

/** Every record of a named supply published by `day` (YYYY-MM-DD), the newest first. */
export function supplyRecords(day: string): SupplyRecord[] {
  const reports: Report[] = [...leadReports, ...moreReports];
  return [...reports.filter(({ published }) => published <= day).flatMap(fromReport), ...fromExamples(day)].sort(newestFirst);
}

/** One supply named at two links of a chain, from one page, is one supply to a company's reader. */
function once(records: SupplyRecord[]): SupplyRecord[] {
  const seen = new Set<string>();
  return records.filter(({ supplier, customer, url }) => {
    const key = `${supplier}|${customer}|${url}`;
    return seen.has(key) ? false : Boolean(seen.add(key));
  });
}

/** A company's own records, both ways. Empty lists mean Lyra holds no record, never that there is no supplier or customer. */
export function companySupply(symbol: string, day: string): { supplies: SupplyRecord[]; suppliedBy: SupplyRecord[] } {
  const asked = symbol.toUpperCase();
  const records = once(supplyRecords(day));
  return {
    supplies: records.filter(({ supplier }) => supplySymbol(supplier) === asked),
    suppliedBy: records.filter(({ customer }) => supplySymbol(customer) === asked),
  };
}

/** Supplier to company, then company to customer: two records, each with its own source. */
export interface TwoSteps {
  first: SupplyRecord;
  second: SupplyRecord;
}

/**
 * Two supplies that meet at one company, for the link of a chain either sits at. They meet on the same written name, so
 * a part and its parent are never joined. It says nothing of the first supply reaching the last customer.
 */
export function twoStepsThrough(link: string, day: string): TwoSteps[] {
  const records = supplyRecords(day);
  const seen = new Set<string>();
  return records.flatMap((first) =>
    records
      .filter((second) => second.supplier === first.customer && second.customer !== first.supplier && (first.link === link || second.link === link))
      .map((second) => ({ first, second })),
  ).filter(({ first, second }) => {
    const key = `${first.supplier}|${first.url}|${second.customer}|${second.url}`;
    return seen.has(key) ? false : Boolean(seen.add(key));
  });
}
