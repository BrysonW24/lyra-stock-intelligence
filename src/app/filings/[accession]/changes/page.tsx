import { notFound } from 'next/navigation';
import { FileText } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { CardLoadFailure } from '@/components/CardErrorBoundary';
import { LogoTile } from '@/components/LogoTile';
import { Action, EmptyState, Notice } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { ReportChanges } from '@/components/filings/ReportChanges';
import { reportWords, yearOf } from '@/components/filings/changes-words';
import { getDashboardData } from '@/lib/data';
import { noYear, writtenDay } from '@/lib/local-day';
import { isAccession } from '@/lib/sec/filing-accession';
import { readFilingComparison, type FilingComparison } from '@/lib/sec/filing-comparison';
import { SCANNED_NAMES } from '@/lib/sec/names';

export const metadata = { title: 'What changed' };
export const revalidate = 3600;

const CORRECTED = {
  all: ['This compares the corrected one.'],
  some: ['The parts it holds are compared.', 'The rest come from the first one.'],
  none: ['It has none of the parts compared here.'],
};

/** What there is to say when the two reports were not compared. */
function NotCompared({ comparison }: { comparison: FilingComparison }) {
  const { state, form, filed, url, earlier, notLoaded } = comparison;
  const thisOne = <Action quiet wide external href={url}>{earlier ? `Open the ${yearOf(filed)} report` : 'Open this report'}</Action>;
  if (state === 'no_earlier' || !earlier) {
    return (
      <>
        <section aria-label="No earlier report" className="terminal-panel rounded-panel">
          <EmptyState icon={FileText} group="research" line="No earlier report to set it against" second={`Lyra found no ${reportWords(form)} from a year before.`} />
        </section>
        {thisOne}
      </>
    );
  }
  const before = <Action quiet wide external href={earlier.url}>{`Open the ${yearOf(earlier.filed)} report`}</Action>;
  if (state === 'not_loaded') {
    return (
      <>
        <Notice kind="trouble" headline={`The ${yearOf(notLoaded === 'before' ? earlier.filed : filed)} report did not load.`} lines={['Lyra needs both to compare them.', 'It tries again while the report is new.']} />
        {notLoaded === 'before' ? thisOne : before}
      </>
    );
  }
  return (
    <>
      <Notice headline="Lyra could not match these two reports." lines={['So nothing is said about what changed.']} />
      {before}
      {thisOne}
    </>
  );
}

/** A yearly or quarterly report against the one a year before, part by part (filing-compare-v3.html). */
export default async function FilingChangesPage({ params }: { params: Promise<{ accession: string }> }) {
  const { accession } = await params;
  if (!isAccession(accession)) notFound();
  const [data, comparison] = await Promise.all([getDashboardData(), readFilingComparison(accession)]);
  const backHref = `/filings/${accession}`;

  if (!comparison || comparison === 'unread') {
    return (
      <AppShell data={data}>
        <div data-follows-text className="mb-3"><PageHeader title="What changed" backHref={backHref} /></div>
        <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:pb-6">
          {comparison === 'unread' ? <CardLoadFailure message="What changed did not load." /> : (
            <Notice headline="Lyra has not compared this report." lines={['It compares new yearly and quarterly reports from the companies it scans.']} />
          )}
          <Action quiet wide external href={`https://www.sec.gov/edgar/search/#/q=%22${accession}%22`}>Find it on SEC EDGAR</Action>
        </div>
      </AppShell>
    );
  }

  const { symbol, form, corrected } = comparison;
  const name = SCANNED_NAMES.find(([scanned]) => scanned === symbol)?.[1];
  const header = <div className="mb-3"><PageHeader title="What changed" sub={`${symbol} · ${reportWords(form)}`} mark={<LogoTile symbol={symbol} name={name} />} backHref={backHref} /></div>;
  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl pb-28 xl:max-w-none xl:pb-6">
        {comparison.state === 'compared' ? (
          <ReportChanges comparison={comparison} read={writtenDay(comparison.readAt.slice(0, 10))}>
            {header}
            {corrected ? (
              <div className="mb-3">
                <Notice kind="caution" headline={`A corrected report was filed on ${noYear(corrected.filed)}.`} lines={CORRECTED[corrected.used]} />
              </div>
            ) : null}
          </ReportChanges>
        ) : (
          <>
            {header}
            <div className="space-y-3"><NotCompared comparison={comparison} /></div>
          </>
        )}
      </div>
    </AppShell>
  );
}
