'use client';

import { ArrowRight, Building2, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { Action, ICON, IconTile, Notice, Tag } from '@/components/ScreenKit';
import { PageHeader, Segmented } from '@/components/ScreenKitForms';
import { TickerLogo } from '@/components/TickerLogo';
import { supplyVerb } from '@/lib/findings/supply-stage';
import type { SupplyRecord, TwoSteps as Path } from '@/lib/findings/supply-records';
import { datedRecord, namesOf, recordsOf, shortStage, stepHref, twoStepsHref, type Known } from './two-step-words';

const CARD = 'terminal-panel rounded-panel';

function Logo({ name, known }: { name: string; known: Known }) {
  const symbol = known[name]?.symbol;
  return symbol ? <TickerLogo symbol={symbol} companyName={name} size={36} /> : <IconTile row icon={Building2} group="research" />;
}

/** The way in, on a link's own screen. It is left out where no record names both sides: the screen already says so. */
export function TwoStepsWayIn({ link, path, known }: { link: string; path: Path; known: Known }) {
  const names = namesOf(path);
  return (
    <section aria-labelledby="two-steps-way-in" className={CARD}>
      <h2 id="two-steps-way-in" className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">Two steps through this link</h2>
      <Link href={twoStepsHref(link)} className="flex items-center gap-[12px] px-[16px] pb-[12px] pt-[8px] hover:bg-well">
        <span className="min-w-0 flex-1">
          <span aria-hidden className="mb-[8px] flex items-center gap-[8px] text-ink-3">
            {names.map((name, at) => (
              <Fragment key={name}>
                {at > 0 ? <ArrowRight size={ICON.small} strokeWidth={ICON.stroke} {...(at === 1 && path.supplier && !path.first ? { strokeDasharray: '3 3', className: 'text-accent' } : {})} /> : null}
                <Logo name={name} known={known} />
              </Fragment>
            ))}
          </span>
          <span className="block text-body text-ink">{names.join(', ')}</span>
          <span className="block text-xs text-ink-3">{recordsOf(path).length === 2 ? '2 of 2 links have a record' : '1 of 2 links has a record'}</span>
        </span>
        <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </Link>
    </section>
  );
}

function Company({ name, known }: { name: string; known: Known }) {
  const does = known[name]?.whatItDoes;
  return (
    <span className="flex items-center gap-[12px]">
      <Logo name={name} known={known} />
      <span className="min-w-0">
        <b className="block text-[15px] font-semibold leading-[1.3] text-ink">{name}</b>
        {does ? <small className="block text-xs text-ink-3">{does}</small> : null}
      </span>
    </span>
  );
}

/** The arrow down from one company to the next: broken and amber where no record shows the supply. */
const Arrow = ({ unverified = false }: { unverified?: boolean }) => (
  <svg aria-hidden viewBox="0 0 36 84" width="36" height="84" className={`shrink-0 self-stretch ${unverified ? 'text-accent' : 'text-blue-info'}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 2V76" strokeDasharray={unverified ? '5 7' : undefined} />
    <path d="m11 70 7 9 7-9" />
  </svg>
);

/** One supply that has a record: the whole step opens it. */
function Step({ link, step, record }: { link: string; step: 1 | 2; record: SupplyRecord }) {
  return (
    <Link href={stepHref(link, step)} className="flex min-h-[84px] items-center gap-[12px] hover:bg-well">
      <Arrow />
      <span className="min-w-0 flex-1">
        <b className="mb-[4px] block text-sub font-semibold leading-[1.3] text-ink">{record.product}</b>
        <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-xs text-ink-3">
          <Tag>{shortStage(record.stage)}</Tag>
          {datedRecord(record)}
        </span>
      </span>
      <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
    </Link>
  );
}

const ROW = 'flex min-h-[84px] items-center gap-[12px]';

function Picture({ link, path: { supplier, company, customer, first, second }, known }: { link: string; path: Path; known: Known }) {
  return (
    <ol aria-label="Who supplies whom" className={`${CARD} p-[16px]`}>
      {supplier ? <li><Company name={supplier} known={known} /></li> : null}
      <li>
        {first ? <Step link={link} step={1} record={first} /> : supplier ? (
          <span className={ROW}>
            <Arrow unverified />
            <span>
              <b className="mb-[4px] block text-sub font-semibold leading-[1.3] text-ink">No sale record</b>
              <Tag kind="caution">Unverified</Tag>
            </span>
          </span>
        ) : null}
        <Company name={company} known={known} />
      </li>
      <li>
        {second ? <Step link={link} step={2} record={second} /> : (
          <span className={ROW}>
            <span aria-hidden className="w-[36px] shrink-0 text-center text-title font-bold text-ink-3">?</span>
            <span>
              <b className="block text-sub font-semibold text-ink">Who buys next is not known</b>
              <small className="block text-xs text-ink-3">Lyra holds no record under the name {company}</small>
            </span>
          </span>
        )}
        {customer ? <Company name={customer} known={known} /> : null}
      </li>
    </ol>
  );
}

function Said({ record }: { record: SupplyRecord }) {
  return (
    <li>
      <b className="block text-[15px] font-semibold text-ink">{record.supplier} {supplyVerb('supplies', record.stage)} {record.customer}</b>
      <span className="block text-sub text-ink-2">{record.product} · {shortStage(record.stage)}</span>
      <small className="block text-xs text-ink-3">{record.publisher}, {datedRecord(record)}</small>
    </li>
  );
}

function Words({ path: { supplier, company, first, second } }: { path: Path }) {
  return (
    <ol className={`${CARD} grid list-decimal gap-[16px] py-[16px] pl-[36px] pr-[16px]`}>
      {first ? <Said record={first} /> : supplier ? <li className="text-sub text-ink-2">Unverified: Lyra has no record of a sale by {supplier} to {company}.</li> : null}
      {second ? <Said record={second} /> : <li className="text-sub text-ink-2"><span className="block">Who buys next is not known.</span><span className="block">Lyra holds no record under the name {company}.</span></li>}
    </ol>
  );
}

/** supply-two-steps-v3.html, frames 2, 4, 5 and 7. */
export function TwoSteps({ link, theme, path, known }: { link: string; theme: string; path: Path; known: Known }) {
  const [look, setLook] = useState<'picture' | 'words'>('picture');
  const { supplier, company, first, second } = path;
  return (
    <div className="space-y-[12px]">
      <PageHeader title={namesOf(path).length === 3 ? 'Two steps' : 'One step'} sub={`${theme} · from checked records`} backFallback={`/supply-chain/${link}`} />
      <Segmented label="How to show it" value={look} onChange={setLook} options={[{ value: 'picture', label: 'Picture' }, { value: 'words', label: 'Words' }]} />
      {look === 'picture' ? <Picture link={link} path={path} known={known} /> : <Words path={path} />}
      {first && second ? <Notice kind="caution" headline="Two links, not one." lines={['Neither record says the first supply went into the second.']} /> : null}
      {!first && supplier ? <Notice kind="caution" headline="One link is unverified." lines={[`Lyra has no record of who sold ${company} the ${supplier} parts.`]} /> : null}
    </div>
  );
}

/** One record as it was checked: how far the supply got, who said so and when, what it does not show, and the source. */
export function RecordCard({ record }: { record: SupplyRecord }) {
  return (
    <>
      <section aria-label="The record" className={`${CARD} space-y-[12px] p-[16px]`}>
        <p className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-xs text-ink-3">
          <Tag kind="plain">{shortStage(record.stage)}</Tag>
          {record.publisher}, {datedRecord(record)}
        </p>
        <p className="text-[15px] font-semibold text-ink">{record.finding}</p>
        <div className="border-t border-line pt-[12px]">
          <h2 className="text-xs text-ink-3">What it does not show</h2>
          <p className="text-[15px] text-ink">{record.limit}</p>
        </div>
      </section>
      <Action quiet block external href={record.url}>Read it at {new URL(record.url).hostname.replace(/^www\./, '')}</Action>
    </>
  );
}

/** The record behind one step: frames 3 and 6. */
export function SupplyStepRecord({ link, record }: { link: string; record: SupplyRecord }) {
  return (
    <div className="space-y-[12px]">
      <PageHeader title={`${record.supplier} to ${record.customer}`} sub="The record behind this step" backFallback={twoStepsHref(link)} />
      <RecordCard record={record} />
    </div>
  );
}
