'use client';

import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/ScreenKitForms';

/** The head of "How this was worked out" while it loads: whose page it is and the way back, read from the address. The company's name comes with the page. */
export function FairValueHead() {
  const symbol = decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase();
  return <PageHeader title="How this was worked out" sub={symbol} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
}
