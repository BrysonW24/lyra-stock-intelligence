import { AppShell } from '@/components/AppShell';
import { readScannerHealth } from '@/app/api/health/scanner';
import { ScanHealthPanel } from '@/components/data/ScanHealthPanel';
import { StoredDataView } from '@/components/data/StoredDataView';
import { getDashboardData } from '@/lib/data';
import { getStoredTables, storedIndexNames } from '@/lib/stored-tables';
import { savedZone } from '@/lib/local-day-server';

export const metadata = { title: 'Stored data' };
export const dynamic = 'force-dynamic';

export default async function StoredDataPage() {
  const [data, tables, zone, scan] = await Promise.all([getDashboardData(), getStoredTables(), savedZone(), readScannerHealth()]);
  // Company and industry are the scan list's, for the rows that name a ticker.
  const industry = new Map((data.tickers ?? []).map((t) => [t.symbol, t.industry]));
  const names = Object.fromEntries((data.signals ?? []).map((s) => [s.symbol, { company: s.companyName, industry: industry.get(s.symbol) }]));
  return (
    <AppShell data={data}>
      {/* The scan check is not in explore-data-v3.html: it came after the drawing, so it follows the drawn page. */}
      <StoredDataView tables={tables} readAt={new Date().toISOString()} zone={zone} names={names} indexes={storedIndexNames()} after={<ScanHealthPanel scan={scan} />} />
    </AppShell>
  );
}
