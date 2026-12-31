/**
 * Which tickers are two share classes of one company, so money in both is money in one company.
 *
 * US share classes only. A company listed on two exchanges, such as BHP in New York and on the ASX, is not joined here.
 * Each pair files with SEC as one company, under one company number. Leaf module: a screen or a server read can use it.
 */

/** Each company's classes, the one the pair is known by first. */
const CLASSES: ReadonlyArray<readonly string[]> = [
  ['GOOGL', 'GOOG'],
  ['BRK.B', 'BRK.A'],
  ['FOXA', 'FOX'],
  ['NWSA', 'NWS'],
];
/** Yahoo and SEC write BRK-B, most readers BRK.B. An ending such as .AX is an exchange, and no pair here has one. */
const spelled = (symbol: string) => symbol.toUpperCase().replace('-', '.');
const placeOf = (symbol: string) => CLASSES.find((classes) => classes.includes(spelled(symbol)));

/** One word for the company behind a ticker: the first of its classes, or the ticker itself. */
export const companyOf = (symbol: string): string => placeOf(symbol)?.[0] ?? symbol;

/** How many companies these tickers are. */
export const companyCount = (symbols: readonly string[]): number => new Set(symbols.map(companyOf)).size;

/** The tickers with the classes of one company side by side, in the order the companies are first met. */
export function byCompany(symbols: readonly string[]): string[][] {
  const companies = new Map<string, string[]>();
  for (const symbol of new Set(symbols)) companies.set(companyOf(symbol), [...(companies.get(companyOf(symbol)) ?? []), symbol]);
  const place = (symbol: string) => placeOf(symbol)?.indexOf(spelled(symbol)) ?? 0;
  return [...companies.values()].map((names) => names.sort((a, b) => place(a) - place(b)));
}
