'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { DayMark } from '@/components/DayMark';
import { LoadingBar } from '@/components/LoadingBars';
import { LocalTime } from '@/components/LocalTime';
import { LogoTile } from '@/components/LogoTile';
import { Action, HeadlineFigure, ListCard, PlainRow } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { RangeBar } from '@/components/ScreenKitPlan';
import type { RowClosesRead } from '@/components/radar/useRowCloses';
import { firstSentence } from '@/components/simple/award-text';
import { safeSourceUrl } from '@/components/SourceLink';
import { subsidiariesOf, type AwardSubsidiary } from '@/lib/award-subsidiaries';
import type { GovAward } from '@/lib/gov-awards';
import { dayLabel, writtenDay } from '@/lib/local-day';
import type { WeekContract } from '@/lib/new-this-week';
import { againstSales, amountSays, amountWithCode, endWords, MONEY_ROWS, moneyRows, outsideSalesYear, overAYear, periodKnown, startWords, type Winner, type YearSales } from './award-figures';
import { awardTitle, companyOf, describedAs, whoLine, type AwardNames } from './awards-words';
import { CompanyContractsCard, ContractRow, heardFor } from './ContractCards';
import { useAwardMoney, type AwardMoneyRead } from './useAwardMoney';

/** The source line's link, 44px to tap by padding with the margin taken back, so the line does not move. */
export const HOW_IT_WORKS = (
  <Link href="/account/how-it-works" className="inline-block -my-[calc((44px-1lh)/2)] py-[calc((44px-1lh)/2)] text-blue-info underline underline-offset-2 hover:text-ink">How it works</Link>
);

/** The page's small line: where the figures came from, that this is research, and how it works. */
export function AwardsFoot({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-ink-3">{children} · Research, not advice ·{' '}{HOW_IT_WORKS}</p>;
}

/** A new contract's own words as a title, and its company where the record gave none. */
export function contractTitle(contract: WeekContract, name: string): string {
  return contract.description === 'No description on the record' ? name : firstSentence(contract.description);
}

export const contractAmount = (contract: WeekContract) => (contract.amountText.startsWith('$') ? `US${contract.amountText}` : contract.amountText);

/** What the record says, each thing under its own name. */
export function Facts({ rows, className }: { rows: [name: string, value: ReactNode][]; className: string }) {
  return (
    <dl className={`divide-y divide-line px-[16px] ${className}`}>
      {rows.filter(([, value]) => value).map(([name, value]) => (
        <div key={name} className="grid gap-1 py-[12px]">
          <dt className="text-xs font-semibold text-ink-3">{name}</dt>
          <dd className="break-words text-body text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * What the contract's own record adds, under what the list already gave. Its rows and both lines are drawn from the
 * start, the values in grey until they are read, so nothing below moves when they come.
 */
function OnItsRecord({ read, listed }: { read: AwardMoneyRead; listed: string }) {
  if (read.status === 'none') return null;
  if (read.status === 'failed') {
    return (
      <div className="grid gap-[12px] border-t border-line px-[16px] py-[12px]">
        <p role="status" className="text-small text-ink-3">USAspending did not give what it could be worth or its payments just now.</p>
        <Action quiet wide onClick={read.again}>Try again</Action>
      </div>
    );
  }
  const rows = read.status === 'read' ? moneyRows(read.money, listed) : MONEY_ROWS.map((name): [string, ReactNode] => [name, <LoadingBar key={name} className="h-[1lh] w-[96px]" />]);
  return (
    <div aria-busy={read.status === 'reading'}>
      <Facts className="border-t border-line" rows={rows} />
      <div className="border-t border-line px-[16px] py-[12px] text-small text-ink-3">
        <p>USAspending does not hold every payment, so the payments figure can be missing or too low.</p>
        <p role="status">{read.status === 'read' ? <>Record read <LocalTime iso={read.money.readAt} /></> : 'Reading its record'}</p>
      </div>
    </div>
  );
}

/** The link out to the record, with the day it was read in its name for people moving by links. */
export function OpenRecord({ url, source, readAt }: { url: string; source: string; readAt: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" data-source-link="link"
      className="flex min-h-[52px] flex-col items-center justify-center rounded-control bg-[image:var(--lyra-brand-gradient)] p-2 text-center text-body font-semibold text-[color:var(--lyra-on-brand)]">
      <span className="inline-flex items-center gap-1">Open on {source} <ArrowUpRight aria-hidden size={16} /></span>
      {/* Keep the date in the link name for people navigating by links. The visible source line follows. */}
      {readAt && <span className="sr-only">, read <LocalTime iso={readAt} /></span>}
    </a>
  );
}

const NO_LINK = <p className="text-sub text-ink-3">No source link was recorded.</p>;
export const VIEW = 'grid min-w-0 grid-cols-1 gap-[12px]';

/** One of this week's new contracts opened (marks-from-home-v3.html, frame 3). */
export function NewContractDetail({ contract, name, hasStockPage, close }: { contract: WeekContract; name: string; hasStockPage: boolean; close: () => void }) {
  const symbol = contract.tickers[0]!;
  const url = safeSourceUrl(contract.sourceUrl);
  return (
    <div className={VIEW}>
      <PageHeader title={contractTitle(contract, name)} sub={`${symbol} · ${name}`} onBack={close} />
      <div className="terminal-panel rounded-card p-[16px]">
        <HeadlineFigure label="New contract" value={contractAmount(contract)} note={`Reported award amount · signed ${dayLabel(contract.awardedOn)} ${contract.awardedOn.slice(0, 4)}`} />
        <p className="mt-[8px]"><DayMark word="New" day={contract.awardedOn} heard={heardFor(contract.awardedOn)} /></p>
      </div>
      <Facts className="terminal-panel rounded-card" rows={[['From', contract.agency], ['Described as', contract.description]]} />
      {hasStockPage ? <ListCard label={`${symbol} in Lyra`}><PlainRow tall chevron name={symbol} second="Open the stock" href={`/tickers/${encodeURIComponent(symbol)}`} /></ListCard> : null}
      {url ? <OpenRecord url={url} source="USAspending" readAt={contract.readAt} /> : NO_LINK}
      <AwardsFoot>USAspending, read <LocalTime iso={contract.readAt} /></AwardsFoot>
    </div>
  );
}

/** What an opened contract and an opened company share. */
interface OpenedProps {
  names: AwardNames;
  prices: RowClosesRead;
  /** When the records were read (ISO), or ''. */
  readAt: string;
  hasStockPage: boolean;
  close: () => void;
}

const priced = (prices: RowClosesRead, symbol: string | undefined) => (symbol && prices.rows[symbol] ? ' · Prices: Yahoo Finance' : '');

/**
 * A contract opened, as explore-awards-v3.html draws it: its amount against a year of its company's sales, who it is
 * from and what for, then its company's contracts on their days over the stock. The bar is left out where Lyra holds
 * no sales for the company, never guessed.
 */
export function AwardDetail({ award, winner, sales, names, prices, readAt, hasStockPage, close, changes }: OpenedProps & {
  award: GovAward;
  winner?: Winner;
  sales?: YearSales;
  /** The row that opens how it reached its amount (award-changes-v3.html, frame 1). Left out where its link is not to one contract's record. */
  changes?: { says: string; onOpen: () => void };
}) {
  const url = safeSourceUrl(award.source.url);
  const against = againstSales(award, sales);
  const ends = endWords(award);
  const record = useAwardMoney(award.source.url);
  return (
    <div className={VIEW}>
      <PageHeader title={awardTitle(award, names)} sub={whoLine(award, names)} onBack={close} />
      <div className="terminal-panel min-w-0 rounded-panel">
        <div className="p-[16px]">
          <HeadlineFigure label={`${award.kind === 'grant' ? 'Grant' : 'Contract'} · ${startWords(award)}`} value={amountWithCode(award)} note={award.amountIssue || award.amountUsd === null ? undefined : amountSays([award])} />
          {against ? (
            <div className="mt-[16px]">
              <RangeBar bare label={`Against a year of its sales: ${against.words}`} head={{ name: 'Against a year of its sales', figure: against.words }} fills={[{ name: 'This contract', share: against.share, tone: 'ink' }]} />
              <p className="mt-[8px] text-small text-ink-3">An award can cover several years, so this is not the share of sales it brings in a year.</p>
            </div>
          ) : sales && !periodKnown(award) ? (
            <p className="mt-[8px] text-small text-ink-3">Its record does not give both a start and an end date, so it is not set against a year of sales.</p>
          ) : sales && overAYear(award) ? (
            <p className="mt-[8px] text-small text-ink-3">Its work lasts more than a year, so it is not set against one year of sales.</p>
          ) : sales && outsideSalesYear(award, sales) ? (
            <p className="mt-[8px] text-small text-ink-3">Its work falls outside the last year of sales Lyra holds, to {writtenDay(sales.yearTo)}, so the two are not compared.</p>
          ) : null}
        </div>
        <Facts className="border-t border-line" rows={[['From', award.agency]]} />
        {changes ? (
          <ul data-how-it-got-here className="border-t border-line px-[16px]">
            <PlainRow tall chevron name="How it got here" second={changes.says} onClick={changes.onOpen} />
          </ul>
        ) : null}
        <Facts className="border-t border-line" rows={[...(ends ? [['Work due to end', ends] as [string, string]] : []), ['Theme', names.wholeTheme(award.theme)], ['Described as', describedAs(award, names)]]} />
        <OnItsRecord read={record} listed={amountWithCode(award)} />
      </div>
      {winner ? <CompanyContractsCard winner={winner} names={names} prices={prices} readAt={readAt} hasStockPage={hasStockPage} /> : null}
      {url ? <OpenRecord url={url} source={award.source.name} readAt={readAt} /> : NO_LINK}
      <AwardsFoot>
        {/* The link above says the source and the day to someone moving by links, so it is not read out twice. */}
        <span aria-hidden={url && readAt ? true : undefined}>{award.source.name}{readAt && <>, read <LocalTime iso={readAt} /></>}</span>
        {against && sales ? ` · Sales: company filings, year to ${writtenDay(sales.yearTo)}` : ''}
        {priced(prices, winner?.symbol)}
      </AwardsFoot>
    </div>
  );
}

/** The businesses whose contracts are left out of a company's figures, each opening the record that names its parent. */
function NotCounted({ company, left }: { company: string; left: AwardSubsidiary[] }) {
  if (!left.length) return null;
  return (
    <ListCard title="Not counted here" sub="Contracts won under these names are left out of the figures above.">
      {left.map((one) => (
        <PlainRow key={one.uei} tall external name={one.name} second={`USAspending names ${company} as its parent, checked ${writtenDay(one.checkedOn)}`} href={one.record} />
      ))}
    </ListCard>
  );
}

/** A company opened from "Who is winning them": its contracts on their days over the stock, then each one to open. */
export function CompanyDetail({ winner, names, prices, readAt, hasStockPage, close, onOpen }: OpenedProps & { winner: Winner; onOpen: (award: GovAward) => void }) {
  const { symbol, awards } = winner;
  const company = companyOf(awards[0]!, names);
  return (
    <div className={VIEW}>
      <PageHeader title={company} sub={[symbol, names.industries[symbol] || names.wholeTheme(winner.theme)].join(' · ')} mark={<LogoTile symbol={symbol} name={company} />} onBack={close} />
      <CompanyContractsCard winner={winner} names={names} prices={prices} readAt={readAt} hasStockPage={hasStockPage} />
      <ListCard label={`Each contract to ${company}`}>
        {awards.map((award) => <ContractRow key={award.id} own award={award} names={names} onOpen={() => onOpen(award)} />)}
      </ListCard>
      <NotCounted company={company} left={subsidiariesOf(symbol)} />
      <AwardsFoot>Contracts: USAspending{readAt && <>, read <LocalTime iso={readAt} /></>}{priced(prices, symbol)}</AwardsFoot>
    </div>
  );
}
