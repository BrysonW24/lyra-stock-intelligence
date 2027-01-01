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

/** Show a known direct outlet or the destination recorded behind a Finnhub redirect. */
export function openingOutlet(source: string, host: string | null | undefined, url: string | null | undefined): string | null {
  const at = host?.trim().toLowerCase().replace(/^www\./, '');
  if (!/^https:\/\/finnhub\.io\//i.test(url ?? '')) {
    // A direct link can identify an outlet even when a legacy row has no stored host.
    if (!url) return null;
    try {
      const link = new URL(url);
      if (!['https:', 'http:'].includes(link.protocol)) return null;
      const known = Object.keys(OUTLETS).find((one) => link.hostname === one || link.hostname.endsWith('.' + one));
      if (!known || (known === 'yahoo.com' && /^yahoo(?: finance)?$/i.test(source.trim()))) return null;
      return plain(OUTLETS[known]!) === plain(source) || plain(known.split('.')[0]!) === plain(source) ? null : OUTLETS[known]!;
    } catch {
      return null;
    }
  }
  if (!at || at === 'finnhub.io') return null;
  const known = Object.keys(OUTLETS).find((one) => at === one || at.endsWith(`.${one}`));
  if (known === 'yahoo.com' && /^yahoo finance$/i.test(source.trim())) return null;
  if (known && (plain(OUTLETS[known]!) === plain(source) || plain(known.split('.')[0]!) === plain(source))) return null;
  return known ? OUTLETS[known]! : at;
}

// Old Yahoo rows can record only the distributor and a Finnhub redirect.
export function publisherUnknown(source: string, host?: string | null, url?: string | null): boolean {
  if (openingOutlet(source, host, url)) return false;
  // A Finnhub redirect without its destination is not proof of any named publisher, whatever Finnhub called it.
  if (/^https:\/\/finnhub\.io\//i.test(url ?? '') && (!host?.trim() || /^(?:www\.)?finnhub\.io$/i.test(host.trim()))) return true;
  if (!/^yahoo(?: finance)?$/i.test(source.trim())) return false;
  if (/^https:\/\/finnhub\.io\//i.test(url ?? '') && /^(?:[a-z0-9-]+\.)*yahoo\.com$/i.test(host?.trim() ?? '')) return false;
  try {
    const link = new URL(url ?? '');
    return !['https:', 'http:'].includes(link.protocol) || !/(?:^|\.)yahoo\.com$/i.test(link.hostname);
  } catch {
    return true;
  }
}

type Attribution = Pick<IntelligenceItem, 'sourceName' | 'opensAt' | 'publisherUnknown'>;

/** Short badge for joined copies. Preserve the source name used for matching. */
export const outletBadge = (item: Attribution): string | undefined =>
  item.publisherUnknown ? 'Publisher unknown' : item.opensAt;

/** "TIKR, by way of Yahoo", or the one name when the story opens where Finnhub found it. */
export const outletWords = (item: Attribution): string => {
  const badge = outletBadge(item);
  return badge ? `${badge}, by way of ${item.sourceName}` : item.sourceName;
};
