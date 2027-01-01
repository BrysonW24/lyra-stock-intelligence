// @vitest-environment jsdom
/** A Solo name the scan does not read, an ASX share say, is called by its company as well as its ticker. */
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WatchTriggers } from '@/components/watchlist/WatchTriggers';
import { saveLocalWatchlist } from '@/lib/local-watchlist';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('@/lib/use-split-history', () => ({ useSplitHistory: () => () => ({ splits: [] }) }));
vi.mock('@/lib/use-solo-quotes', () => {
  const quotes = {
    'QHC.AX': { name: 'Made Up Mining Limited', price: 12.5, currency: 'AUD' },
    'QHD.AX': { name: 'Made Up Rail Limited', price: 8, currency: 'AUD' },
    'QHE.AX': { price: 3, currency: 'AUD' },
  };
  return { useSoloQuotes: () => quotes };
});
vi.mock('@/lib/supabase/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => false }));

beforeEach(() => installMemoryStorage());
afterEach(() => cleanup());

it('names the company on a row with a price level and on one without, and the ticker once where no company is known', async () => {
  saveLocalWatchlist([{ symbol: 'QHC.AX', targetBuyPrice: 10 }, { symbol: 'QHD.AX' }, { symbol: 'QHE.AX' }]);
  const { container } = render(<WatchTriggers rows={[]} signals={[]} soloMode />);
  const face = (symbol: string) => container.querySelector(`[data-watch-list] a[href="/tickers/${symbol}"]`)?.closest('li')?.textContent ?? '';
  await waitFor(() => expect(face('QHC.AX')).toContain('Made Up Mining Limited'));
  expect(face('QHD.AX')).toContain('Made Up Rail Limited');
  expect(face('QHE.AX')).not.toContain('Limited');
  expect(container.querySelector('[data-watch-table]')!.textContent).toContain('Made Up Mining Limited');
});
