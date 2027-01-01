import { notFound } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { LogoTile } from '@/components/LogoTile';
import { Action, ICON, ListCard, Notice, SourceLine } from '@/components/ScreenKit';
import { TryAgain } from '@/components/TryAgain';
import { PageHeader } from '@/components/ScreenKitForms';
import { FiledPrice } from '@/components/filings/OpenedFiling';
import { ChangedCard } from '@/components/filings/ChangedCard';
import { COUNTED_FROM } from '@/components/filings/filed-figure';
import { filingTitle } from '@/components/filings/filings-words';
import { getDashboardData } from '@/lib/data';
import { companyLine, groupsBySymbol } from '@/lib/group-names';
import { readFilingComparison } from '@/lib/sec/filing-comparison';
import { filingUrl } from '@/lib/sec/filing-index';
import { FORM_WORDS, keptFilingIndex, keptFilingsOf } from '@/lib/sec/filings-live';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { accessionFromUrl, checkWords, isAccession, readFilingSummary, readMinutes } from '@/lib/sec/filing-summaries';

export const metadata = { title: 'Filing summary' };
export const revalidate = 3600;

const day = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** One filing with a stored summary, as explore-filings-v3.html's frame 1b draws it: what the price has done since, then what the filing says. */
export default async function FilingSummaryPage({ params }: { params: Promise<{ accession: string }> }) {
  const { accession } = await params;
  if (!isAccession(accession)) notFound();
  const [data, summary, comparison] = await Promise.all([getDashboardData(), readFilingSummary(accession), readFilingComparison(accession)]);

  const nameOf = (symbol: string) => SCANNED_NAMES.find(([listed]) => listed === symbol)?.[1];
  const aboutOf = (symbol: string) => [symbol, companyLine(nameOf(symbol), groupsBySymbol(data.tickers ?? [])[symbol])].filter(Boolean).join(' · ');

  if (!summary || summary === 'unread') {
    // A report compared but not summarised is still known by its company and form, and leads with what changed.
    const report = comparison && comparison !== 'unread' ? comparison : null;
    return (
      <AppShell data={data}>
        <div data-follows-text className="mb-3">{report ? (
          <PageHeader title={filingTitle(report.form, FORM_WORDS[report.form] ?? report.form)} sub={aboutOf(report.symbol)} mark={<LogoTile symbol={report.symbol} name={nameOf(report.symbol)} />} backHref="/filings" />
        ) : <PageHeader title="Filing" sub={`Accession ${accession}`} backHref="/filings" />}</div>
        <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:pb-6">
          {report ? <ChangedCard comparison={report} /> : null}
          {summary === 'unread' ? (
            <>
              <Notice kind="trouble" headline="Lyra could not check for a summary." lines={['The filing itself is on SEC EDGAR.']} />
              <TryAgain />
            </>
          ) : <Notice headline="Lyra has not summarised this filing." lines={['Only new filings from the companies Lyra scans are summarised, and only when every line can be checked against the filing.', 'The filing itself is on SEC EDGAR.']} />}
          {report ? <Action wide external href={report.url}>Open on SEC EDGAR</Action> : (
            <Action wide external href={`https://www.sec.gov/edgar/search/#/q=%22${accession}%22`}>Find it on SEC EDGAR</Action>
          )}
        </div>
      </AppShell>
    );
  }

  // The summary keeps the form alone. The list Lyra has already read says what a current report covers ("Results").
  const [listed, index] = await Promise.all([
    keptFilingsOf(summary.symbol).catch(() => null),
    keptFilingIndex(summary.symbol).catch(() => null),
  ]);
  // The newest amendment SEC's list ties to this report. The summary is of the report as first filed.
  const amendedBy = index?.filings.find((filing) => filing.accession === accession)?.amendedBy?.at(-1);
  const amendment = index?.filings.find((filing) => filing.accession === amendedBy);
  const covers = listed?.filings.find((filing) => accessionFromUrl(filing.url) === accession)?.covers ?? FORM_WORDS[summary.form] ?? summary.form;
  return (
    <AppShell data={data}>
      <div data-follows-text className="mb-3">
        <PageHeader title={filingTitle(summary.form, covers)} sub={aboutOf(summary.symbol)} mark={<LogoTile symbol={summary.symbol} name={nameOf(summary.symbol)} />} backHref="/filings" />
      </div>
      <article data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:pb-6">
        {index && amendment ? (
          <Notice
            kind="caution"
            headline={`Amended on ${day.format(new Date(amendment.filed))}.`}
            lines={['This summary is of the first version.']}
            link={{ label: `Open the ${amendment.form} on SEC EDGAR`, href: filingUrl(index.cik, amendment), external: true }}
          />
        ) : null}
        <FiledPrice symbol={summary.symbol} form={summary.form} filed={summary.filed} covers={covers} />
        {comparison === 'unread' && ['10-K', '10-Q'].includes(summary.form) ? (
          <>
            <Notice headline="Lyra could not check what changed." />
            <TryAgain />
          </>
        ) : null}
        {comparison && comparison !== 'unread' ? <ChangedCard comparison={comparison} /> : null}
        <ListCard title="What the filing says" sub={`AI summary · ${readMinutes(summary)} min read`} foot={['Each line opens the passage it came from.']}>
          {summary.lines.map((line) => (
            <li key={line.quote} className="border-b border-line last:border-b-0">
              <details className="group/line">
                <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-[12px] py-[12px] text-body font-semibold leading-snug text-ink [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 break-words">{line.text}</span>
                  <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3 transition-transform group-open/line:rotate-90" />
                </summary>
                <blockquote className="mb-3 border-l-2 border-line-strong pl-3 text-sub text-ink-2">
                  <span className="mb-1 block text-xs font-semibold text-ink-3">From the filing</span>
                  {line.quote}
                </blockquote>
              </details>
            </li>
          ))}
        </ListCard>
        <Action wide external href={summary.edgarUrl}>Open on SEC EDGAR</Action>
        <p className="text-xs leading-relaxed text-ink-3">{[...checkWords(summary), `${COUNTED_FROM}.`].map((words) => <span key={words} className="block">{words}</span>)}</p>
        <SourceLine source={`Filing: SEC EDGAR, read ${day.format(new Date(summary.readAt))} · summary written ${day.format(new Date(summary.writtenAt))} · Prices: Yahoo Finance`} />
      </article>
    </AppShell>
  );
}
