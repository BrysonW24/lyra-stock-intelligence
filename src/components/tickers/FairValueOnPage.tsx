import { cache } from 'react';
import { readFairValue, type FairValueView, type Priced } from '@/lib/fair-value/stored';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { FairValueCard, FairValueUnread } from './FairValueCard';

/** The stock page draws the card twice, for a phone and for a laptop, and reads once. */
export const readFairValueOnce = cache(
  async (symbol: string, name: string, signals: readonly Priced[]): Promise<FairValueView | 'unread'> => readFairValue(await createSupabaseServerClient().catch(() => null), symbol, name, signals),
);

/** The fair-value card on the stock page, from what Lyra already keeps: no view of it asks the SEC. */
export async function FairValueOnPage({ symbol, name, signals }: { symbol: string; name: string; signals: readonly Priced[] }) {
  const view = await readFairValueOnce(symbol, name, signals);
  return view === 'unread' ? <FairValueUnread /> : <FairValueCard view={view} />;
}
