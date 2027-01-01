import { supplySymbol, twoStepsThrough, type TwoSteps } from '@/lib/findings/supply-records';
import { getThemeCompanies } from '@/lib/world-radar';
import { namesOf, type Known } from './two-step-words';

/**
 * Supplier, company, customer: two steps along a chain, each with the record that shows it, as supply-two-steps-v3.html
 * draws them. Two records that meet at a company are two links and never one: neither says the first supply went into
 * the second. Read on the server, so the records are in no browser file.
 */

/**
 * The one path a link shows: what reached a company there, then what it supplies. Without one, what leaves the link and
 * where it goes next. Without that either, the newest record there, with the step nobody has a record of left unknown.
 * Undefined where no record names both sides.
 */
export function pathThrough(link: string, day: string): TwoSteps | undefined {
  const paths = twoStepsThrough(link, day);
  return paths.find(({ first, second }) => first && second?.link === link) ?? paths[0];
}

/** The ticker and the few words for each company of a path. A part of a company has its parent's logo, and not its words. */
export function knownIn(path: TwoSteps): Known {
  return Object.fromEntries(namesOf(path).map((name) => {
    const symbol = supplySymbol(name) ?? undefined;
    const does = getThemeCompanies().find((company) => company.symbol === symbol && company.whatItDoes && company.name.toLowerCase().startsWith(name.toLowerCase()))?.whatItDoes;
    return [name, { ...(symbol ? { symbol } : {}), ...(does ? { whatItDoes: does } : {}) }];
  }));
}
