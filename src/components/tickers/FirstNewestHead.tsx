'use client';

import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/ScreenKitForms';

/** The head of "First and newest" while it loads: whose page it is and the way back, read from the address. */
export function FirstNewestHead() {
  const symbol = decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase();
  return <PageHeader title="First and newest" sub={`${symbol} · as the SEC has them`} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
}
