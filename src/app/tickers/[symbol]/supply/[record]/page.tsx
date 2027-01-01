import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { CompanySupplyRecord } from '@/components/tickers/SuppliersAndCustomers';
import { getDashboardData } from '@/lib/data';
import { companyRecord } from '@/lib/findings/company-supply';
import { localDayIso } from '@/lib/local-day';

type Params = { params: Promise<{ symbol: string; record: string }> };

async function read(params: Params['params']) {
  const { symbol, record } = await params;
  const ticker = decodeURIComponent(symbol).toUpperCase();
  return { ticker, found: companyRecord(ticker, record, localDayIso(new Date())) };
}

export async function generateMetadata({ params }: Params) {
  const { found } = await read(params);
  return { title: found?.title ?? 'Supply record' };
}

/** One record of a company's suppliers or customers, one tap down from its card on the stock page. */
export default async function CompanySupplyRecordPage({ params }: Params) {
  const { ticker, found } = await read(params);
  if (!found) notFound();
  return (
    <AppShell data={await getDashboardData()}>
      <CompanySupplyRecord symbol={ticker} found={found} />
    </AppShell>
  );
}
