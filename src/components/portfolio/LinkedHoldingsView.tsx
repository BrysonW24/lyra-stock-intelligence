'use client';

import { useRouter } from 'next/navigation';
import { Building2, ChevronRight, Link2 } from 'lucide-react';
import Link from 'next/link';
import { useOwnBook } from '@/components/portfolio/use-index-or-stocks';
import { Action, EmptyState, HeadlineFigure, ICON, IconTile, ListCard, Notice, PlainRow, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { RecordCard } from '@/components/supply-chain/TwoSteps';
import { shortStage } from '@/components/supply-chain/two-step-words';
import { TickerLogo } from '@/components/TickerLogo';
import { holdingLinks, linksLine, LINKED_HREF, recordHref, recordSymbol, type HoldingLinks, type LinkRecord, type SharedCustomer } from '@/lib/findings/holding-links';
import type { SupplyRecord } from '@/lib/findings/supply-records';
import { stageWords } from '@/lib/findings/supply-stage';
import { howItWorks } from '@/lib/how-it-works-links';
import { isPriced, sharesOfAll, uniqueNames, withPortfolioWeights } from '@/lib/portfolio-totals';
import type { DashboardData, PortfolioHolding } from '@/types/scanner';

/** Portfolio's way in. With one holding there is nothing to link, so no row. */
export function LinkedHoldingsRow({ holdings, records }: { holdings: PortfolioHolding[]; records: readonly LinkRecord[] }) {
  const names = uniqueNames(holdings);
  if (names.length < 2) return null;
  return <PlainRow name="Holdings that are linked" second={linksLine(holdingLinks(names, records))} icon={Link2} chevron href={LINKED_HREF} />;
}

/** The share of everything held that these names are, in percent. Null unless every holding has a worth in one money. */
export function shareHeld(holdings: PortfolioHolding[], symbols: readonly string[], fx: DashboardData['fx']): number | null {
  if (!holdings.every((holding) => isPriced(holding) && !holding.splitCheck && !holding.splitUnclear)) return null;
  const shares = sharesOfAll(withPortfolioWeights(holdings), fx ?? null);
  const sum = shares?.filter(({ symbol }) => symbols.includes(recordSymbol(symbol))).reduce((total, { portfolioWeight }) => total + portfolioWeight, 0);
  return sum !== undefined && Number.isFinite(sum) && sum > 0 ? sum : null;
}

const Logo = ({ symbol, name }: { symbol: string | null; name: string }) =>
  symbol ? <TickerLogo symbol={symbol} companyName={name} size={36} /> : <IconTile row icon={Building2} group="research" />;

/** One line from each holding to the customer they share. It stretches with its rows, which grow with the reader's text. */
function Lines({ count }: { count: number }) {
  const mid = (count * 68) / 2;
  return (
    <svg aria-hidden viewBox={`0 0 40 ${count * 68}`} preserveAspectRatio="none" className="h-full w-[40px] self-stretch text-blue-info" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      {Array.from({ length: count }, (_, at) => <path key={at} vectorEffect="non-scaling-stroke" d={`M1 ${at * 68 + 34} C24 ${at * 68 + 34} 14 ${mid} 36 ${mid}`} />)}
      <path vectorEffect="non-scaling-stroke" d={`m30 ${mid - 6} 7 6-7 6`} />
    </svg>
  );
}

function SharedCard({ customer: { name, symbol, from }, of, share }: { customer: SharedCustomer; of: number; share: number | null }) {
  return (
    <section aria-label={`Same customer: ${name}`} className="terminal-panel rounded-panel p-[16px]">
      <HeadlineFigure label="Same customer" value={name} />
      <p className="text-sub text-ink-2">{from.length} of your {of} holdings{share === null ? '' : `, ${Math.round(share)}% of your portfolio`}</p>
      <div className="mt-[8px] grid grid-cols-[minmax(0,1fr)_40px_auto] items-center gap-[8px]">
        <ul aria-label={`Holdings that supply ${name}`} className="grid auto-rows-fr">
          {from.map((record) => (
            <li key={record.supplierSymbol}>
              {/* The address names a holding, so it is asked for only when tapped. */}
              <Link href={recordHref(record)} prefetch={false} className="flex h-full min-h-[68px] items-center gap-[8px] hover:bg-well">
                <Logo symbol={record.supplierSymbol} name={record.supplier} />
                <span className="min-w-0 flex-1">
                  <b className="block font-semibold leading-[1.25] text-ink">{record.supplierSymbol}</b>
                  <small className="block text-xs text-ink-3">{record.short}</small>
                  <small className="block text-xs text-ink-3">{shortStage(record.stage)}</small>
                </span>
                <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
        <Lines count={from.length} />
        <span className="grid max-w-[84px] justify-items-center gap-[4px] text-center">
          <Logo symbol={symbol} name={name} />
          <b className="text-sub font-semibold leading-[1.25] text-ink">{name}</b>
        </span>
      </div>
    </section>
  );
}

function SuppliesCard({ supplies }: { supplies: LinkRecord[] }) {
  return (
    <ListCard title="One of your holdings supplies another">
      {supplies.map((record) => (
        <li key={recordHref(record)}>
          <Link href={recordHref(record)} prefetch={false} className="flex min-h-[60px] flex-wrap items-center gap-[8px] py-[8px] hover:bg-well">
            <Logo symbol={record.supplierSymbol} name={record.supplier} />
            <span>
              <b className="block font-semibold leading-[1.25] text-ink">{record.supplierSymbol}</b>
              <small className="block text-xs text-ink-3">{record.short}, {shortStage(record.stage).toLowerCase()}</small>
            </span>
            <svg aria-hidden viewBox="0 0 44 12" width="44" height="12" className="shrink-0 text-blue-info" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M1 6H40M34 1l7 5-7 5" /></svg>
            <span className="sr-only">to</span>
            <Logo symbol={record.customerSymbol} name={record.customer} />
            <span>
              <b className="block font-semibold leading-[1.25] text-ink">{record.customerSymbol}</b>
              <small className="block text-xs text-ink-3">{record.customer}</small>
            </span>
            <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="ml-auto shrink-0 text-ink-3" />
          </Link>
        </li>
      ))}
    </ListCard>
  );
}

function Found({ links: { shared, supplies }, names, holdings, fx, checked }: { links: HoldingLinks; names: string[]; holdings: PortfolioHolding[]; fx: DashboardData['fx']; checked: number }) {
  return (
    <>
      {shared.map((customer) => (
        <SharedCard key={customer.symbol ?? customer.name} customer={customer} of={names.length} share={shareHeld(holdings, customer.from.map(({ supplierSymbol }) => supplierSymbol), fx)} />
      ))}
      {supplies.length ? <SuppliesCard supplies={supplies} /> : null}
      <SourceLine lines={[{ text: `Checked your ${names.length} holdings against ${checked} records` }, { text: 'Other links may exist' }]} href={howItWorks('watchlistPortfolio')} />
    </>
  );
}

/** holdings-share-suppliers-v3.html: the links between what the reader holds, each from a checked record. */
export function LinkedHoldingsView({ data, records, checked }: { data: DashboardData; records: readonly LinkRecord[]; /** How many records there are, those of companies nobody can hold included. */ checked: number }) {
  const router = useRouter();
  const { holdings, known } = useOwnBook(data);
  const names = uniqueNames(holdings);
  const links = holdingLinks(names, records);
  return (
    <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:pb-6">
      <PageHeader backHref="/portfolio" title="Holdings that are linked" sub="From checked records" />
      {data.unavailable ? (
        <>
          <Notice kind="trouble" headline="Your holdings did not load." lines={['No link is shown until they do.']} />
          <Action quiet wide onClick={() => router.refresh()}>Try again</Action>
        </>
      ) : !known ? (
        <section aria-busy="true" aria-label="Holdings that are linked" className="terminal-panel rounded-panel p-[16px]">
          <p className="text-small text-ink-3">Reading your holdings.</p>
        </section>
      ) : names.length < 2 ? (
        <section className="terminal-panel rounded-panel">
          <EmptyState icon={Link2} line="Add two holdings to see links" action={<Action href="/portfolio#add-holding">Add holding</Action>} />
        </section>
      ) : !links.shared.length && !links.supplies.length ? (
        <section className="terminal-panel rounded-panel">
          <EmptyState icon={Link2} line="No links found in the records" second={`Lyra checked your ${names.length} holdings against ${checked} records, which does not prove there are none.`} />
        </section>
      ) : <Found links={links} names={names} holdings={holdings} fx={data.fx} checked={checked} />}
    </div>
  );
}

/** The record behind one link. What a shared customer means is said only to a reader who holds two of its suppliers. */
export function LinkedRecordView({ data, record, records, old }: { data: DashboardData; record: SupplyRecord; records: readonly LinkRecord[]; old: boolean }) {
  const { holdings } = useOwnBook(data);
  const shared = holdingLinks(uniqueNames(holdings), records).shared.find(({ from }) => from.some(({ supplier, customer }) => supplier === record.supplier && customer === record.customer));
  return (
    <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:pb-6">
      <PageHeader backFallback={LINKED_HREF} title={`${record.supplier} to ${record.customer}`} sub={record.stage ? stageWords({ stage: record.stage }) : 'Stage not stated'} />
      <RecordCard record={record} />
      {old ? <Notice kind="caution" headline="This record is over three years old." lines={['Lyra has not found a newer one.']} /> : null}
      {shared ? <Notice headline="What a shared customer means" lines={[`If ${shared.name} orders less, more than one of your holdings may feel it.`, 'No record says how much.']} /> : null}
    </div>
  );
}
