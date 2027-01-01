'use client';

import { useEffect, useState } from 'react';
import checks from '@/lib/generated/theme-checks.json';
import { localDayIso, writtenDay } from '@/lib/local-day';
import chainReports from '@/lib/generated/chain-reports.json';
import { SentencesText } from '@/components/Sentences';
import { filingsWatched, type FilingQuestions } from '@/lib/theme-filings';
import { themeEvidence } from '@/lib/theme-library';
import moreReports from '@/lib/generated/chain-more-reports.json';
import { isSupplyStage, stageWords, type SupplyStage } from '@/lib/findings/supply-stage';

type Check = (typeof checks)[number];

// The article date, editorial review and price day have different meanings. A price refresh
// must never advance the review, even for a page left open past the due date.
function useSydneyDay() {
  const [day, setDay] = useState('');
  useEffect(() => {
    const update = () => setDay(localDayIso(new Date()));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return day;
}

function Publication({ check }: { check: Pick<Check, 'url' | 'publisher' | 'published'> }) {
  return (
    <a className="inline-flex min-h-[44px] items-center text-sub text-blue-info underline underline-offset-2"
      href={check.url} target="_blank" rel="noopener noreferrer">
      {check.publisher} · {writtenDay(check.published)}
    </a>
  );
}

function Evidence({ check, day }: { check: Check; day: string }) {
  return (
    <>
      <Publication check={check} />
      <p className="text-xs text-ink-3">
        Checked {writtenDay(check.checked)} · {day > check.due ? 'Review overdue since' : 'Review due'} {writtenDay(check.due)}
      </p>
    </>
  );
}

/** The way to the filing behind a question. Lyra's own question has none. */
function FilingLink({ filings, asked }: { filings?: FilingQuestions | null; asked: { symbol: string; openQuestion?: string } }) {
  const filing = filings?.bySymbol[asked.symbol];
  if (!filing || filing.question !== asked.openQuestion) return null;
  return <a className="inline-flex min-h-[44px] items-center text-blue-info underline underline-offset-2" href={filing.url} target="_blank" rel="noopener noreferrer">Open the filing<span className="sr-only">, opens in a new tab</span></a>;
}

/** Where the companies' places in this theme come from: what is new this week, what is old, and what is still open. */
function CompanySources({ slug, day, filings }: { slug: string; day: string; filings?: FilingQuestions | null }) {
  const { companies, newThisWeek, newest, oldSources, queue } = themeEvidence(slug, day, filings?.bySymbol);
  if (companies === 0) return null;
  const open = queue.filter(({ reason }) => reason === 'open-question');
  const unsourced = queue.filter(({ reason, company }) => reason === 'no-source' || (reason === 'open-question' && !company.sourceUrl));
  return (
    <>
      <p className="mt-3 font-semibold text-ink">Company sources</p>
      {newThisWeek.length > 0 ? (
        <>
          <p>New in the last 7 days:</p>
          <ul>{newThisWeek.map(({ symbol, name, sourceDate }) => <li key={symbol}>{name} · {writtenDay(sourceDate!)}</li>)}</ul>
        </>
      ) : (
        <p>No new company source in the last 7 days.</p>
      )}
      {newThisWeek.length === 0 && newest ? <p>Newest: {newest.name} · {writtenDay(newest.sourceDate!)}</p> : null}
      {oldSources > 0 ? <p>{oldSources} of {companies} rest on a source over a year old.</p> : null}
      {unsourced.length > 0 ? <p>Lyra’s own view, no source: {unsourced.map(({ company }) => company.name).join(', ')}</p> : null}
      {open.length > 0 ? (
        <>
          <p className="mt-2 font-semibold text-ink">Open questions</p>
          <ul className="space-y-1">{open.map(({ company }) => <li key={company.symbol}><span className="font-medium text-ink">{company.name}</span><SentencesText text={company.openQuestion!} /><FilingLink filings={filings} asked={company} /></li>)}</ul>
        </>
      ) : null}
      {filings === undefined ? null : <p className="mt-2 text-xs text-ink-3">{filingsWatched(filings, companies)}</p>}
    </>
  );
}

/** `filings`: what new SEC filings put in question here. Null when none could be read; left out where they were not asked for. */
export function ResearchCheck({ slug, filings }: { slug: string; filings?: FilingQuestions | null }) {
  const day = useSydneyDay();
  const check = checks.find((item) => item.slug === slug);
  if (!check || (day && day < check.checked)) return null;
  return (
    <details className="terminal-panel rounded-card px-[16px]">
      <summary className="min-h-[44px] cursor-pointer py-3 text-sub font-semibold text-ink">
        Evidence for this idea{day > check.due ? ' · Review overdue' : ''}
      </summary>
      <div className="pb-3 text-sub text-ink-2">
        <p>{check.finding}</p>
        <p className="mt-2 font-semibold text-ink">What to question</p>
        <p>{check.limit}</p>
        <Evidence check={check} day={day} />
        {day ? <CompanySources slug={slug} day={day} filings={filings} /> : null}
      </div>
    </details>
  );
}

// Only attach a named relationship to the exact stage described by the source.
// Companies which merely share this stage must never inherit the relationship.
const examples: Record<string, { source: string; supplier: string; customer: string; basis: string; limit: string; stage?: SupplyStage }> = {
  'semi-foundries': {
    source: 'agi-infrastructure', supplier: 'TSMC', customer: 'NVIDIA', basis: 'NVIDIA says its Vera Rubin chips use TSMC manufacturing.',
    limit: 'A change of foundry for a later chip would break this link for that design.',
  },
  'agi-advanced-packaging': {
    source: 'semiconductors', supplier: 'Amkor', customer: 'NVIDIA', stage: 'agreed', basis: 'NVIDIA reported agreements to expand advanced packaging at Amkor.',
    limit: 'A delay at a new plant could push back deliveries.',
  },
  'semi-packaging-test': {
    source: 'semiconductors', supplier: 'Amkor', customer: 'NVIDIA', stage: 'agreed', basis: 'NVIDIA reported agreements for packaging in Arizona and South Korea.',
    limit: 'Reserved capacity can go unused if orders shift to another site.',
  },
};

/**
 * How far the supply got when the source was written, on the closed row, so a deal and a delivery never look the same.
 * `noPeriod`: the source was read again for when the supply is due, and gives nothing. With neither, Lyra has not checked and says nothing.
 */
function Stage({ stage, period, noPeriod }: { stage?: string; period?: string; noPeriod?: boolean }) {
  if (!isSupplyStage(stage)) return null;
  return <span className="block font-normal text-ink-2">{stageWords({ stage, period })}{noPeriod && !period ? ' · period not stated' : ''}</span>;
}

type Report = { supplier?: string; customer?: string; kind: string; publisher: string; published: string; url: string; finding: string; limit: string; stage?: string; period?: string; noPeriod?: boolean };

/** Who the record is about comes first, so two rows of one kind and day can be told apart closed. A source can name no buyer. */
function ReportRow({ report }: { report: Report }) {
  return (
    <details className="terminal-panel rounded-card px-[16px]">
      <summary className="min-h-[44px] cursor-pointer py-3 text-sub font-semibold text-ink">
        {report.supplier ? <span className="block">{report.supplier}{report.customer ? ` for ${report.customer}` : ''}</span> : null}
        <span className={report.supplier ? 'block font-normal text-ink-2' : 'block'}>{report.kind} · {writtenDay(report.published)}</span>
        <Stage stage={report.stage} period={report.period} noPeriod={report.noPeriod} />
      </summary>
      <div className="space-y-2 pb-3 text-sub text-ink-2">
        <p>{report.finding}</p>
        <p>{report.limit}</p>
        <Publication check={report} />
      </div>
    </details>
  );
}

/** Further named supplies at the same stage, the newest first. The lead record stays with RelationshipCheck, above these. */
export function MoreRelationships({ id }: { id: string }) {
  const day = useSydneyDay();
  const reports = moreReports.filter((item) => item.id === id && day >= item.published).sort((a, b) => b.published.localeCompare(a.published));
  return reports.map((report) => <ReportRow key={report.url} report={report} />);
}

export function RelationshipCheck({ id, inputs }: { id: string; inputs: string[] }) {
  const day = useSydneyDay();
  // Past reports have a publication day only. Never borrow a theme's review date or imply a current contract.
  const report = chainReports.find((item) => item.id === id);
  if (report && day >= report.published) {
    return <ReportRow report={report} />;
  }
  const example = Object.hasOwn(examples, id) ? examples[id] : undefined;
  const check = checks.find((item) => item.slug === example?.source);
  if (!example || !check || (day && day < check.checked)) {
    return (
      <div className="text-sub text-ink-2">
        {inputs.length > 0 && <p>Inputs for this stage include {inputs.join(', ')}.</p>}
        <p>Lyra groups these companies by role.</p>
        <p>Who buys from whom is unverified.</p>
      </div>
    );
  }
  return (
    <details className="terminal-panel rounded-card px-[16px]">
      <summary className="min-h-[44px] cursor-pointer py-3 text-sub font-semibold text-ink">
        <span className="block">{example.supplier} for {example.customer}</span>
        <span className="block font-normal text-ink-2">{day > check.due ? 'Past example · Review overdue' : 'Reported relationship'}</span>
        <Stage stage={example.stage} />
      </summary>
      <div className="pb-3 text-sub text-ink-2">
        <p>Supplier · {example.supplier}</p>
        <p>Customer · {example.customer}</p>
        <p className="mt-2">{example.basis}</p>
        <p>{example.limit}</p>
        <Evidence check={check} day={day} />
      </div>
    </details>
  );
}
