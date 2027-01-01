'use client';

import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/ScreenKitForms';

/** A supply record's head while it loads. The two names come with the page, so it says only what is loading. */
export function SupplyRecordHead() {
  const symbol = decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase();
  return <PageHeader title="Supply record" sub="Loading the record" backFallback={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
}
