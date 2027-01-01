import { changeWords } from '@/components/fundamentals/company-figures';
import { HealthChecks } from '@/components/fundamentals/HealthChecks';
import { readSecCompany } from '@/lib/sec/read';

const DAY = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * One US-listed company's health checks, read from SEC EDGAR when its figures are opened, and how far its yearly revenue moved,
 * with the filing both are from. Nothing is stored in the database.
 */
export async function CompanyHealth({ symbol }: { symbol: string }) {
  const row = await readSecCompany(symbol).catch(() => null);
  if (!row) return null;
  if (row.state !== 'ok') {
    return <p className="mt-3 text-xs text-ink-3">{row.state === 'none' ? 'SEC has no recent US-dollar annual accounts for this company, so its health is not checked.' : row.state === 'unclear' ? 'The SEC\'s records do not point to one company for this ticker, so its health is not checked.' : 'SEC EDGAR did not answer just now, so the health checks are missing, not empty.'}</p>;
  }
  return (
    <div className="mt-3 space-y-1.5" data-testid="company-health">
      <HealthChecks figures={row.figures} />
      {row.figures.revenueGrowth === null ? null : <p className="text-sub text-ink-2">Revenue {changeWords(row.figures.revenueGrowth)} on the year before, as filed.</p>}
      <p className="text-xs text-ink-3">SEC EDGAR: year to {DAY(row.figures.periodEnd)}, {row.figures.form} filed {DAY(row.figures.filed)}.</p>
    </div>
  );
}
