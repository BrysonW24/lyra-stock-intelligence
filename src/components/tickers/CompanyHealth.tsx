import { HealthChecks } from '@/components/fundamentals/HealthChecks';
import { readSecCompany, type FundamentalsRow } from '@/lib/sec/read';

const DAY = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const NOT_ANSWERED = 'SEC EDGAR did not answer just now, so the health checks are missing, not empty.';
/** Why there are no checks. */
const NO_CHECKS: Record<Exclude<FundamentalsRow['state'], 'ok'>, string> = {
  none: 'SEC has no recent US-dollar annual accounts for this company, so its health is not checked.',
  unclear: "The SEC's records do not point to one company for this ticker, so its health is not checked.",
  pending: NOT_ANSWERED,
  failed: NOT_ANSWERED,
  'not-saved': "Lyra has not saved this company's accounts, so its health is not checked.",
  'not-loaded': 'The accounts Lyra saved did not load just now, so the health checks are missing, not empty.',
};

/** One US-listed company's health checks, when its figures are opened: from SEC EDGAR, or from the accounts saved each morning (lib/sec/saved-accounts.ts). */
export async function CompanyHealth({ symbol }: { symbol: string }) {
  const row = await readSecCompany(symbol).catch(() => null);
  if (!row) return null;
  if (row.state !== 'ok') {
    return <p className="mt-3 text-xs text-ink-3">{NO_CHECKS[row.state]}</p>;
  }
  return (
    <div className="mt-3 space-y-1.5" data-testid="company-health">
      <HealthChecks figures={row.figures} />
      <p className="text-xs text-ink-3">SEC EDGAR: year to {DAY(row.figures.periodEnd)}, {row.figures.form} filed {DAY(row.figures.filed)}.</p>
    </div>
  );
}
