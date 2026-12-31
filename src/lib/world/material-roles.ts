/**
 * Who makes, buys or hedges each raw material, one row for a company and a material, each read from a page the company
 * published or filed. The rows live in content/material-roles.jsonl. A row says what its own page says and no more:
 * a company with no row shown is "not checked yet", never "does not".
 */
import rolesData from '@/lib/generated/material-roles.json';

/**
 * What the page says about the price risk.
 * - ahead: a price is fixed ahead for this material, so a jump hurts less for a while.
 * - floor: a deal sets the lowest price it is paid.
 * - market: the opposite of ahead. A fixed-price sale is hedged back to the market price, so it earns no padlock.
 * - unclear: it hedges raw materials and the part read does not name this one.
 */
export type HedgeKind = 'ahead' | 'floor' | 'market' | 'unclear';
export const DEAL_STEPS = ['planned', 'signed', 'delivered'] as const;
export type DealStep = (typeof DEAL_STEPS)[number];

export interface MaterialRole {
  symbol: string;
  name: string;
  material: string;
  makes?: true;
  buys?: true;
  hedge?: HedgeKind;
  /** What the page says about this material, in Lyra's words. */
  says: string;
  /** The other company whose filing this was read in. Left out for the company's own. */
  filedBy?: string;
  /** How far a supply deal has got, and when it got there. */
  deal?: { step: DealStep; when: string };
  source: { kind: 'yearly-report' | 'release'; /** The day it was filed or published. */ day: string; covers?: string; url: string };
  /** Who first read the page and when, then who else opened the same page. The second is never the first (material-roles.test.ts). */
  read: PageCheck;
  openedAgain: PageCheck | null;
}

/** One lane's own look at a page. For the record only: no screen prints it. */
export type PageCheck = { by: string; on: string };

const ALL = rolesData as MaterialRole[];

/**
 * The rows a reader sees. A link shows only once somebody other than its first reader has opened its page. A company read twice for
 * one material keeps its newest page.
 */
export function shownRoles(rows: readonly MaterialRole[] = ALL): MaterialRole[] {
  const newest = new Map<string, MaterialRole>();
  for (const row of rows) {
    if (!row.openedAgain || row.openedAgain.by === row.read.by) continue;
    const key = `${row.material}:${row.symbol}`;
    const held = newest.get(key);
    if (!held || row.source.day > held.source.day) newest.set(key, row);
  }
  return [...newest.values()];
}

/** Whether the row earns the padlock: the page fixes or floors the price of this very material. */
export const isHedged = ({ hedge }: Pick<MaterialRole, 'hedge'>): boolean => hedge === 'ahead' || hedge === 'floor';

export interface MaterialSidesRead {
  material: string;
  makes: MaterialRole[];
  buys: MaterialRole[];
  hedges: MaterialRole[];
  /**
   * A yearly report was read for this material and none earns the padlock. A release would not say, and a report that
   * hedges without naming the metal is not clear, so with either the answer is still not known.
   */
  noHedge: boolean;
  /** Companies on a supply-chain link that uses the material, with no page checked for it. */
  unread: number;
}

/** The sides of one material. `linked` is every company on a link that uses it. */
export function sidesOf(material: string, linked: readonly { symbol: string }[] = [], rows?: readonly MaterialRole[]): MaterialSidesRead {
  const read = shownRoles(rows).filter((row) => row.material === material);
  const hedges = read.filter(isHedged);
  const known = new Set(read.map((row) => row.symbol));
  return {
    material,
    makes: read.filter((row) => row.makes),
    buys: read.filter((row) => row.buys),
    hedges,
    noHedge: hedges.length === 0 && read.some((row) => row.source.kind === 'yearly-report' && !row.filedBy) && !read.some((row) => row.hedge === 'unclear'),
    unread: new Set(linked.map(({ symbol }) => symbol).filter((symbol) => !known.has(symbol))).size,
  };
}

export const hasSource = (sides: MaterialSidesRead): boolean => sides.makes.length + sides.buys.length > 0;
