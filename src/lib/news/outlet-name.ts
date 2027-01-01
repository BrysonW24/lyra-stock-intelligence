/**
 * The outlet a story really opens at. Finnhub names the site it found a story on, and its link often opens another: of 45
 * stored as "Yahoo" on 1 January 2027, 29 did. The news worker keeps the host each new link opens at (opening_outlet.py).
 */
import type { IntelligenceItem } from '@/lib/intelligence';

/** Hosts seen behind Finnhub's links, by the name each outlet uses for itself. Any other host is shown as it is. */
const OUTLETS: Record<string, string> = {
  '247wallst.com': '24/7 Wall St.',
  'barchart.com': 'Barchart',
  'benzinga.com': 'Benzinga',
  'chartmill.com': 'ChartMill',
  'cnbc.com': 'CNBC',
  'fool.com': 'The Motley Fool',
  'seekingalpha.com': 'Seeking Alpha',
  'stocktwits.com': 'Stocktwits',
  'thestreet.com': 'TheStreet',
  'tikr.com': 'TIKR',
  'trefis.com': 'Trefis',
  'yahoo.com': 'Yahoo',
};

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Null when the link opens at the outlet already named, is not one of Finnhub's, or has not said where it opens. */
export function openingOutlet(source: string, host: string | null | undefined, url: string | null | undefined): string | null {
  const at = host?.trim().toLowerCase().replace(/^www\./, '');
  if (!at || at === 'finnhub.io' || !/^https:\/\/finnhub\.io\//i.test(url ?? '')) return null;
  if (at.split('.').some((part) => plain(part) === plain(source))) return null;
  const known = Object.keys(OUTLETS).find((one) => at === one || at.endsWith(`.${one}`));
  return known ? OUTLETS[known]! : at;
}

/** "TIKR, by way of Yahoo", or the one name when the story opens where Finnhub found it. */
export const outletWords = ({ sourceName, opensAt }: Pick<IntelligenceItem, 'sourceName' | 'opensAt'>): string =>
  opensAt ? `${opensAt}, by way of ${sourceName}` : sourceName;
