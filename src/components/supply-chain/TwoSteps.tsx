'use client';

import { ArrowRight, Building2, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { Action, ICON, IconTile, Notice, Tag } from '@/components/ScreenKit';
import { PageHeader, Segmented } from '@/components/ScreenKitForms';
import { TickerLogo } from '@/components/TickerLogo';
import { supplyVerb } from '@/lib/findings/supply-stage';
import { writtenDay } from '@/lib/local-day';
import type { SupplyRecord } from '@/lib/findings/supply-records';
import { namesOf, shortStage, stepHref, twoStepsHref, type Known, type SupplyPath } from './two-step-words';

const CARD = 'terminal-panel rounded-panel';

function Logo({ name, known }: { name: string; known: Known }) {
  const symbol = known[name]?.symbol;
  return symbol ? <TickerLogo symbol={symbol} companyName={name} size={36} /> : <IconTile row icon={Building2} group="research" />;
}

/** The way in, on a link's own screen. It is left out where no record names both sides: the screen already says so. */
export function TwoStepsWayIn({ link, path, known }: { link: string; path: SupplyPath; known: Known }) {
  const names = namesOf(path);
  return (
    <section aria-labelledby="two-steps-way-in" className={CARD}>
      <h2 id="two-steps-way-in" className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">Two steps through this link</h2>
      <Link href={twoStepsHref(link)} className="flex items-center gap-[12px] px-[16px] pb-[12px] pt-[8px] hover:bg-well">
        <span className="min-w-0 flex-1">
          <span aria-hidden className="mb-[8px] flex items-center gap-[8px] text-ink-3">
            {names.map((name, at) => (
              <Fragment key={name}>
                {at > 0 ? <ArrowRight size={ICON.small} strokeWidth={ICON.stroke} /> : null}
                <Logo name={name} known={known} />
              </Fragment>
            ))}
          </span>
          <span className="block text-body text-ink">{names.join(', ')}</span>
          <span className="block text-xs text-ink-3">{path.length === 2 ? '2 of 2 links have a record' : '1 of 2 links has a record'}</span>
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
        <b className="block font-semibold leading-[1.3] text-ink">{name}</b>
        {does ? <small className="block text-xs text-ink-3">{does}</small> : null}
      </span>
    </span>
  );
}

/** The arrow down from one company to the next. */
const Arrow = () => (
  <svg aria-hidden viewBox="0 0 36 84" width="36" height="84" className="shrink-0 self-stretch text-blue-info" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 2V76" />
    <path d="m11 70 7 9 7-9" />
  </svg>
);

const dated = (record: SupplyRecord) => `${writtenDay(record.published)}${record.period ? `, ${record.period}` : ''}`;

function Picture({ link, path, known }: { link: string; path: SupplyPath; known: Known }) {
  return (
    <ol aria-label="Who supplies whom" className={`${CARD} p-[16px]`}>
      <li><Company name={path[0].supplier} known={known} /></li>
      {path.map((record, at) => (
        <li key={record.url + record.customer}>
          <Link href={stepHref(link, at + 1)} className="flex min-h-[84px] items-center gap-[12px] hover:bg-well">
            <Arrow />
            <span className="min-w-0 flex-1">
              <b className="mb-[4px] block text-sub font-semibold leading-[1.3] text-ink">{record.product}</b>
              <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-xs text-ink-3">
                <Tag>{shortStage(record.stage)}</Tag>
                {dated(record)}
              </span>
            </span>
            <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
          </Link>
          <Company name={record.customer} known={known} />
        </li>
      ))}
      {path.length === 1 ? (
        <li className="flex min-h-[84px] items-center gap-[12px]">
          <span aria-hidden className="w-[36px] shrink-0 text-center text-title font-bold text-ink-3">?</span>
          <span>
            <b className="block text-sub font-semibold text-ink">Who buys next is not known</b>
            <small className="block text-xs text-ink-3">Lyra has no record past here</small>
          </span>
        </li>
      ) : null}
    </ol>
  );
}

function Words({ path }: { path: SupplyPath }) {
  return (
    <ol className={`${CARD} grid list-decimal gap-[16px] py-[16px] pl-[36px] pr-[16px]`}>
      {path.map((record) => (
        <li key={record.url + record.customer}>
          <b className="block font-semibold text-ink">{record.supplier} {supplyVerb('supplies', record.stage)} {record.customer}</b>
          <span className="block text-sub text-ink-2">{record.product} · {shortStage(record.stage)}</span>
          <small className="block text-xs text-ink-3">{record.publisher}, {dated(record)}</small>
        </li>
      ))}
      {path.length === 1 ? <li className="text-sub text-ink-2">Lyra has no record of who buys next.</li> : null}
    </ol>
  );
}

/** supply-two-steps-v3.html, frames 2, 5 and 7. */
export function TwoSteps({ link, theme, path, known }: { link: string; theme: string; path: SupplyPath; known: Known }) {
  const [look, setLook] = useState<'picture' | 'words'>('picture');
  return (
    <div className="space-y-[12px]">
      <PageHeader title={path.length === 2 ? 'Two steps' : 'One step'} sub={`${theme} · from checked records`} backFallback={`/supply-chain/${link}`} />
      <Segmented label="How to show it" value={look} onChange={setLook} options={[{ value: 'picture', label: 'Picture' }, { value: 'words', label: 'Words' }]} />
      {look === 'picture' ? <Picture link={link} path={path} known={known} /> : <Words path={path} />}
      {path.length === 2 ? <Notice kind="caution" headline="Two links, not one." lines={['Neither record says the first supply went into the second.']} /> : null}
    </div>
  );
}

/** The record behind one step: frames 3 and 6. */
export function SupplyStepRecord({ link, record }: { link: string; record: SupplyRecord }) {
  return (
    <div className="space-y-[12px]">
      <PageHeader title={`${record.supplier} to ${record.customer}`} sub="The record behind this step" backFallback={twoStepsHref(link)} />
      <section aria-label="The record" className={`${CARD} space-y-[12px] p-[16px]`}>
        <p className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-xs text-ink-3">
          <Tag kind="plain">{shortStage(record.stage)}</Tag>
          {record.publisher}, {dated(record)}
        </p>
        <p className="font-semibold text-ink">{record.finding}</p>
        <div className="border-t border-line pt-[12px]">
          <h2 className="text-xs text-ink-3">What it does not show</h2>
          <p className="text-ink">{record.limit}</p>
        </div>
      </section>
      <Action quiet block external href={record.url}>Read it at {new URL(record.url).hostname.replace(/^www\./, '')}</Action>
    </div>
  );
}
