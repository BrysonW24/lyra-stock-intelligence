'use client';

import { useParams } from 'next/navigation';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';

/** Who is counted, its head while it loads, read from the address. What the price is set against comes with the page. */
export function CountedHead() {
  const symbol = decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase();
  return <PageHeader title="Who is counted" sub={symbol} mark={<LogoTile symbol={symbol} />} backFallback={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
}
