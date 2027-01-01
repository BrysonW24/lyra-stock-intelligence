import { vi } from 'vitest';
import { readMonthlyPrices } from '@/lib/world/monthly-prices';

/** The synthetic source answers at the fixture's clock, independent of the machine running this test. */
export async function readMonthlyAt(at: number, fetchImpl: typeof fetch, url: string, key: string) {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
  try {
    return await readMonthlyPrices(at, fetchImpl, url, key);
  } finally {
    clock.mockRestore();
  }
}
