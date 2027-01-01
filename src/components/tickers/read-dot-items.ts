import { cache } from 'react';
import { readNewRows } from '@/components/tickers/read-new';
import { everyResult } from '@/components/tickers/results-item';
import type { NewItem } from '@/components/tickers/what-is-new';
import { keptFilingIndex } from '@/lib/sec/filings-live';
import { keptQuarters } from '@/lib/sec/read';

/**
 * What the dots on the price line are numbered from: the rows under What is new, and every quarter's results Events
 * lists. What is new holds only the newest results, so a year's line had one of its four. How it is doing and What is new
 * both ask this, so a row and its dot always carry one number. Newest first, and nothing is asked of SEC.
 */
export const readDotItems = cache(async (symbol: string): Promise<readonly NewItem[]> => {
  const [rows, quarters, index] = await Promise.all([readNewRows(symbol), keptQuarters(symbol).catch(() => null), keptFilingIndex(symbol).catch(() => null)]);
  const shown = new Set(rows.map(({ id }) => id));
  const older = everyResult(quarters, index?.filings ?? []).filter(({ id }) => !shown.has(id));
  return older.length === 0 ? rows : [...rows, ...older].sort((a, b) => b.day.localeCompare(a.day));
});
