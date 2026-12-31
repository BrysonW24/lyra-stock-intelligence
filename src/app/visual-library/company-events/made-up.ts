import { doingViews, type Closes } from '@/components/tickers/how-it-is-doing';
import { whatIsNew, type NewItem, type NewReason } from '@/components/tickers/what-is-new';
import { isTradingDayOn } from '@/lib/market-calendar';

/** Northwind Robotics is made up, and so is every close, filing and award here. One close is missing, as a source can leave one out. */
const MISSING = '2026-09-14';
const dates: string[] = [];
for (let at = Date.parse('2025-06-02T00:00:00Z'); at <= Date.parse('2026-12-30T00:00:00Z'); at += 86_400_000) {
  const day = new Date(at).toISOString().slice(0, 10);
  if (isTradingDayOn(day, 'US') && day !== MISSING) dates.push(day);
}
const line = (start: number, rise: number, swing: number): Closes => ({ dates, closes: dates.map((_, place) => Number((start + rise * place + swing * Math.sin(place / 9)).toFixed(2))), lastDayFinished: true });

export const OWN = line(210, 0.34, 9);
export const VIEWS = doingViews('NWR', OWN, 'S&P 500', line(5400, 2.1, 60));

const REASONS: NewReason[] = [
  { kind: 'insider_buy', symbol: 'NWR', role: 'officer', date: '2026-05-12', dateIs: 'traded', valueUsd: 1_000_000, shares: 5400, sourceUrl: 'https://www.sec.gov/', readAt: '2026-12-30T02:00:00Z' },
  { kind: 'gov_award', symbol: 'NWR', agency: 'US Navy', purpose: 'Warehouse robots', date: '2026-09-11', amountUsd: 48_000_000, sourceUrl: 'https://www.usaspending.gov/', readAt: '2026-12-30T02:00:00Z' },
];
/** Out at 4:20pm in New York, after the close. */
const RESULTS: NewItem = { id: 'results', kind: 'results', title: 'Sales up 22% on a year earlier', meta: 'Results to 31 Oct · announced 10 Dec', value: 'US$412m', href: 'https://www.sec.gov/', day: '2026-12-10', dated: { kind: 'published', at: '2026-12-10T21:20:00Z' } };

export const ITEMS = whatIsNew(REASONS, RESULTS);
