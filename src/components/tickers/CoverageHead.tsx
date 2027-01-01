'use client';

import { useParams } from 'next/navigation';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';

/** All coverage's head while it loads, read from the address. The company's name comes with the page, so its line says what is loading. */
export function CoverageHead() {
  const symbol = decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase();
  return <PageHeader title={`${symbol} in the news`} sub="Loading the stories" mark={<LogoTile symbol={symbol} />} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
}
