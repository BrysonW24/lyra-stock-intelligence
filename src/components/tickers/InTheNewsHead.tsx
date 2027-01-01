'use client';

import { useParams } from 'next/navigation';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';

/** The news page's head while it loads: whose page it is and the way back, read from the address. The company's name comes with the page. */
export function InTheNewsHead() {
  const symbol = decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase();
  return <PageHeader title={symbol} sub={`${symbol} · in the news`} mark={<LogoTile symbol={symbol} />} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
}
