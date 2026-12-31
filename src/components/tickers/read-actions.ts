import { cache } from 'react';
import { readActions } from '@/lib/market/corporate-actions';
import { isRetired } from '@/lib/retired-symbols';

/**
 * A company's splits and dividends, asked once a page for the chart and the Dividend row. A retired ticker may now be
 * another company's, so its own are never asked for.
 */
export const readActionsOnce = cache(async (symbol: string) => ((await isRetired(symbol)) ? null : readActions(symbol)));

/** How long the chart waits for them. Past it the chart draws without, and says so. */
const WAIT_MS = 2_500;

/** Null when they did not come back in time, or at all. */
export async function actionsForChart(symbol: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS); });
  try {
    return await Promise.race([readActionsOnce(symbol), late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
