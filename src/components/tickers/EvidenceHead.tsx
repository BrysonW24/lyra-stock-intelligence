import { PageHeader } from '@/components/ScreenKitForms';
import { TickerLogo } from '@/components/TickerLogo';
import { PAGE_TITLE } from './evidence-words';

/** Back is not loaded ahead of a tap: the name may be the reader's own. */
export function EvidenceHead({ symbol, companyName }: { symbol: string; companyName?: string }) {
  return (
    <PageHeader
      title={PAGE_TITLE}
      sub={`${symbol} · nine kinds of evidence`}
      mark={<TickerLogo symbol={symbol} companyName={companyName ?? symbol} size={36} />}
      backHref={`/tickers/${encodeURIComponent(symbol)}`}
      backPrefetch={false}
    />
  );
}
