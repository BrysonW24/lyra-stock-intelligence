import type { ScoreRead } from '@/lib/live-signals';
import { isTradingDayOn } from '@/lib/market-calendar';

/** The day the made-up source sent no close for. */
export const NO_CLOSE = '2026-11-09';
const SET: Record<string, number> = { '2026-09-30': 52, '2026-12-09': 66, '2026-12-10': 66, '2026-12-11': 77, '2026-12-14': 74, '2026-12-15': 71, '2026-12-30': 68 };

/** A made-up company's scores at each US close from 23 September to 30 December 2026. */
export const READ: ScoreRead = {
  days: Array.from({ length: 99 }, (_, place) => new Date(Date.UTC(2026, 8, 23 + place)).toISOString().slice(0, 10))
    .filter((day) => isTradingDayOn(day, 'US') && day !== NO_CLOSE)
    .map((day, place) => ({ day, score: SET[day] ?? Math.round(60 + 9 * Math.sin(place / 6)), close: 300 + place * 0.55 })),
  since: '2025-12-31',
  currency: 'USD',
};

export const TOO_NEW: ScoreRead = { days: READ.days.slice(-1), since: '2026-12-21', currency: 'USD' };
export const EDGES = { alert: 75, watchlist: 60 };
