'use client';

import { useParams } from 'next/navigation';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';
import { AGAINST_TITLE } from './against-industry';

/** The comparison's head while it loads, read from the address. The industry's name comes with the page. */
export function AgainstIndustryHead() {
  const symbol = decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase();
  return <PageHeader title={AGAINST_TITLE} sub={symbol} mark={<LogoTile symbol={symbol} />} backFallback={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
}
