import type { Paired } from '@/lib/sec/first-newest';

/** "First and newest" for one company, on one figure, with one quarter opened. */
export function firstNewestHref(symbol: string, figure?: Paired, quarterEnd?: string): string {
  const query = new URLSearchParams({ ...(figure ? { figure } : {}), ...(quarterEnd ? { quarter: quarterEnd } : {}) }).toString();
  return `/tickers/${encodeURIComponent(symbol)}/first-and-newest${query ? `?${query}` : ''}`;
}
