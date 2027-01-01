import { Building2, ChevronRight, Link2 } from 'lucide-react';
import Link from 'next/link';
import { ICON, IconTile, Notice, PlainRow, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { RecordCard } from '@/components/supply-chain/TwoSteps';
import { shortStage } from '@/components/supply-chain/two-step-words';
import { TickerLogo } from '@/components/TickerLogo';
import { companyRecordHref, companySides, nameInRecords, type CompanyRecord } from '@/lib/findings/company-supply';
import type { SupplyRecord } from '@/lib/findings/supply-records';
import { stageWords } from '@/lib/findings/supply-stage';
import { localDayIso, writtenDay } from '@/lib/local-day';
import { INDEX_FUNDS } from '@/lib/market/index-funds';

const TITLE = 'Its suppliers and customers';

const Logo = ({ symbol, name }: { symbol: string | null; name: string }) =>
  symbol ? <TickerLogo symbol={symbol} companyName={name} size={36} /> : <IconTile row icon={Building2} group="research" />;

/**
 * The line down the left, in pieces: each row draws its own, as tall as the row is, so it holds at any text size.
 * Solid where a record shows the supply; broken and amber where Lyra holds none.
 */
const LINE = 'pointer-events-none absolute left-[8px] border-current';
const look = (known: boolean) => (known ? 'text-blue-info' : 'border-dashed text-accent');

const Through = ({ known }: { known: boolean }) => <span aria-hidden className={`${LINE} inset-y-0 border-l-[2.5px] ${look(known)}`} />;
/** Out of a row, then down. */
const Leaves = ({ known }: { known: boolean }) => <span aria-hidden className={`${LINE} bottom-0 top-1/2 w-[20px] rounded-tl-[9px] border-l-[2.5px] border-t-[2.5px] ${look(known)}`} />;
/** Down, then into a row. */
const Enters = ({ known }: { known: boolean }) => (
  <>
    <span aria-hidden className={`${LINE} bottom-1/2 top-0 w-[16px] rounded-bl-[9px] border-b-[2.5px] border-l-[2.5px] ${look(known)}`} />
    <svg aria-hidden viewBox="0 0 8 12" width="8" height="12" className={`pointer-events-none absolute left-[18px] top-1/2 -translate-y-[7px] ${known ? 'text-blue-info' : 'text-accent'}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="m1.5 1 5 5-5 5" />
    </svg>
  </>
);

const ROW = 'flex min-h-[68px] items-center gap-[12px] py-[6px] pl-[28px]';
const HEADING = 'relative pb-[2px] pl-[28px] text-xs text-ink-3';

function Row({ of, record, name, symbol }: { of: string; record: SupplyRecord; name: string; symbol: string | null }) {
  return (
    // The address names a stock, so it is asked for only when tapped.
    <Link href={companyRecordHref(of, record)} prefetch={false} className={`${ROW} hover:bg-well`}>
      <Logo symbol={symbol} name={name} />
      <span className="min-w-0 flex-1">
        <b className="block break-words font-semibold leading-[1.25] text-ink">{name}</b>
        <small className="block text-xs text-ink-3">{record.short}</small>
        <small className="block text-xs text-ink-3">{`${shortStage(record.stage)}${record.stage ? '' : ','} ${writtenDay(record.published).replace(/^\d+ /, '')}`}</small>
      </span>
      <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
    </Link>
  );
}

const NoRecord = ({ what }: { what: string }) => (
  <span className={ROW}>
    <span aria-hidden className="w-[36px] shrink-0 text-center text-title font-bold text-ink-3">?</span>
    <span className="min-w-0">
      <b className="block font-semibold leading-[1.25] text-ink">No {what} on record</b>
      <small className="block text-xs text-ink-3">There may be some</small>
    </span>
  </span>
);

/**
 * Who supplies a company and whom it supplies, on its own page (company-page-supply-v3.html), each row opening the
 * record that says so. With no record either way it says that in one line. A fund that follows an index has neither.
 */
export function SuppliersAndCustomers({ symbol, companyName, day = localDayIso(new Date()) }: { symbol: string; companyName: string; day?: string }) {
  if (Object.hasOwn(INDEX_FUNDS, symbol.toUpperCase())) return null;
  const sides = companySides(symbol, day);
  const { suppliers, customers } = sides;
  const count = suppliers.length + customers.length;
  const name = nameInRecords(sides) ?? companyName;
  const supplied = suppliers.length > 0;
  const supplies = customers.length > 0;
  return (
    <div className="grid gap-[8px]">
      <section aria-label={TITLE} className="terminal-panel rounded-panel px-[16px] pb-[12px] pt-[16px]">
        <h2 className="pb-[4px] text-body font-[650] text-ink">{TITLE}</h2>
        {count === 0 ? (
          <ul><PlainRow tall icon={Link2} name="No record found" second="That does not prove there are none." /></ul>
        ) : (
          <>
            <h3 className={HEADING}>Suppliers</h3>
            <ul aria-label={`Suppliers of ${name}`}>
              {supplied ? suppliers.map((record, at) => (
                <li key={companyRecordHref(symbol, record)} className="relative">
                  {at > 0 ? <Through known /> : null}
                  <Leaves known />
                  <Row of={symbol} record={record} name={record.supplier} symbol={record.supplierSymbol} />
                </li>
              )) : <li className="relative"><Leaves known={false} /><NoRecord what="supplier" /></li>}
            </ul>
            <div className="relative flex min-h-[80px] items-center gap-[12px] pl-[28px]">
              <Enters known={supplied} />
              {/* Out of the bottom of the logo, back to the line, then down to the customers. */}
              <span aria-hidden className={`pointer-events-none absolute left-[18px] top-[calc(50%+18px)] h-[10px] w-[28px] rounded-br-[9px] border-b-[2.5px] border-r-[2.5px] border-current ${look(supplies)}`} />
              <span aria-hidden className={`${LINE} bottom-0 top-[calc(50%+25.5px)] w-[10px] rounded-tl-[9px] border-l-[2.5px] border-t-[2.5px] ${look(supplies)}`} />
              <Logo symbol={symbol} name={name} />
              <b className="min-w-0 break-words text-title font-bold text-ink">{name}</b>
            </div>
            <h3 className={HEADING}><Through known={supplies} />Customers</h3>
            <ul aria-label={`Customers of ${name}`}>
              {supplies ? customers.map((record, at) => (
                <li key={companyRecordHref(symbol, record)} className="relative">
                  {at < customers.length - 1 ? <Through known /> : null}
                  <Enters known />
                  <Row of={symbol} record={record} name={record.customer} symbol={record.customerSymbol} />
                </li>
              )) : <li className="relative"><Enters known={false} /><NoRecord what="customer" /></li>}
            </ul>
          </>
        )}
      </section>
      {count > 0 ? <SourceLine lines={[{ text: `From ${count} checked record${count === 1 ? '' : 's'}` }, { text: 'Others may exist' }]} /> : null}
    </div>
  );
}

/** The record behind one row, with the way on to the company at its other end. */
export function CompanySupplyRecord({ symbol, found: { record, title, old, other, parts } }: { symbol: string; found: CompanyRecord }) {
  return (
    <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:pb-6">
      <PageHeader
        title={title}
        sub={record.stage ? stageWords({ stage: record.stage }) : 'Stage not stated'}
        backFallback={`/tickers/${encodeURIComponent(symbol)}`}
        backPrefetch={false}
      />
      <RecordCard record={record} />
      {parts.map(({ name, of }) => <Notice key={name} headline={`The record names ${name}.`} lines={[`It is part of ${of}.`]} />)}
      {old ? <Notice kind="caution" headline="This record is over three years old." lines={['Lyra has not found a newer one.']} /> : null}
      {other ? (
        <section aria-label={`Open ${other.name}`} className="terminal-panel rounded-panel px-[16px]">
          <Link href={`/tickers/${encodeURIComponent(other.symbol)}`} prefetch={false} className="flex min-h-[60px] items-center gap-[12px] py-[8px] hover:bg-well">
            <Logo symbol={other.symbol} name={other.name} />
            <span className="min-w-0 flex-1">
              <b className="block break-words font-semibold leading-[1.25] text-ink">{other.name}</b>
              <small className="block text-xs text-ink-3">Who supplies it, and who it supplies</small>
            </span>
            <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
          </Link>
        </section>
      ) : null}
    </div>
  );
}
