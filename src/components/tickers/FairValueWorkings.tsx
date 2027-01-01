import type { ReactNode } from 'react';
import { Banknote, Calendar, ChartPie, Coins, Landmark, ShoppingCart, Wallet, type LucideIcon } from 'lucide-react';
import { ICON, Notice, PlainRow, SourceLine } from '@/components/ScreenKit';
import { BandBar, RangeKey } from '@/components/ScreenKitPlan';
import { Sentences } from '@/components/Sentences';
import { edgarFilingUrl } from '@/lib/investor-filings';
import type { PeerRow } from '@/lib/fair-value/estimate';
import type { FairValueView } from '@/lib/fair-value/stored';
import { writtenDay } from '@/lib/local-day';
import { CompanyCard } from './CompanyCard';
import { scaleOf } from './FairValueRanges';
import {
  ADVICE, CASES, companiesFoot, comparedOn, countWords, groupsOf, growthWords, hasRange, isShown, MEASURE, missingFrom, noEstimateWords, NOT_ENOUGH, priceLabels, sharesWords, SHRINKING, TITLE,
  type RangeGroup, type ShownView,
} from './fair-value-words';
import { moneyWords } from './money-words';

const SAYS = 'text-sub text-ink-2';
const SMALL = 'text-small leading-[1.5] text-ink-3';
/** A row that reaches both edges of its card, with a line over it. */
const ACROSS = '-mx-[16px] border-t border-line px-[16px]';

const MEANS: Record<RangeGroup['key'], string> = {
  past: 'What people have usually paid for each dollar of its sales, profit and free cash.',
  similar: 'What people pay now for companies in the same line of business.',
  flow: 'What its future cash could be worth today, in a poor case and a good case.',
};

/** One group of ranges: each on its own line with the latest price marked, all cards on one scale. */
function GroupCard({ view, group, at }: { view: ShownView; group: RangeGroup; at: (value: number) => number }) {
  const price = view.value.price!;
  const { range, subject, quote } = priceLabels(view);
  const missing = missingFrom(view, group.key);
  return (
    <CompanyCard title={group.title}>
      <p className={SAYS}>{MEANS[group.key]}</p>
      {/* A card with no range at all says so once. */}
      {hasRange(group) ? null : <p data-no-range className="text-sub font-semibold text-ink">No range</p>}
      <div className="grid gap-[12px] empty:hidden">
        {(hasRange(group) ? group.rows : []).map(({ name, line }) => {
          if (line.state === 'none') return <p key={name} data-no-range className={`flex justify-between gap-[8px] ${SAYS}`}><span>{name}</span> <span>No range</span></p>;
          const place = name ? `${name}, ${line.place}` : `${line.place[0]!.toUpperCase()}${line.place.slice(1)}`;
          const figure = range(line);
          // BandBar takes a single accessible name. Separate the range from the dated quote.
          const spoken = [
            `${place} ${figure}.`,
            `${subject} ${quote}.`,
          ];
          return <BandBar key={name} from={at(line.low)} to={at(line.high)} marks={[at(price)]} head={{ name: place, figure }} label={spoken.join('\n\n')} />;
        })}
      </div>
      {missing.length ? <p className={SMALL}><Sentences plain headline={missing[0]} lines={missing.slice(1)} /></p> : null}
    </CompanyCard>
  );
}

/** The cash-flow assumptions, a poor case beside a good one. */
function AssumptionsCard() {
  const cells = 'grid grid-cols-2 gap-x-[12px] gap-y-[4px] py-[12px]';
  return (
    <CompanyCard title="The assumptions">
      <p className={SAYS}>The same for every company.</p>
      <div>
        <p aria-hidden className={`${ACROSS} grid grid-cols-2 gap-x-[12px] py-[8px] text-sub font-semibold text-ink`}><span>Poor case</span> <span>Good case</span></p>
        <dl>
          {CASES.map(({ name, poor, good }) => (
            <div key={name} className={`${ACROSS} ${cells} text-sub text-ink-2`}>
              <dt className="col-span-2 text-body font-semibold text-ink">{name}</dt>
              <dd><span className="sr-only">Poor case: </span>{poor}</dd>
              <dd><span className="sr-only">Good case: </span>{good}</dd>
            </div>
          ))}
        </dl>
        <p className={`${ACROSS} pt-[12px] ${SAYS}`}>{SHRINKING}</p>
      </div>
    </CompanyCard>
  );
}

const mark = (Icon: LucideIcon) => <Icon aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="text-ink" />;

/** The yearly figures the ranges were worked out from, and only those: one that was not used is not listed. */
function FiguresCard({ view }: { view: ShownView }) {
  const { newest, value, quarterShares } = view;
  if (!newest) return null;
  const flow = value.cashFlowInputs;
  const rows: Array<{ name: string; icon: LucideIcon; second?: string; value: string } | null> = [
    newest.sales === null ? null : { name: 'Sales', icon: ShoppingCart, second: flow ? growthWords(flow.salesGrowth) : undefined, value: moneyWords(newest.sales) },
    newest.netIncome === null ? null : { name: 'Profit', icon: Coins, second: 'After tax', value: moneyWords(newest.netIncome) },
    // A year that spent more than it took in has no free cash to divide the price by, so there is no figure to list.
    newest.freeCash === null || newest.freeCash <= 0 ? null : { name: 'Free cash', icon: Banknote, second: 'Before pay given in shares', value: moneyWords(newest.freeCash) },
    flow && { name: 'Free cash, three-year average', icon: Banknote, second: 'After pay given in shares', value: moneyWords(flow.startingCash) },
    flow && { name: 'Cash', icon: Wallet, value: moneyWords(flow.cash) },
    flow && { name: 'Debt', icon: Landmark, value: moneyWords(flow.debt) },
    newest.dilutedShares === null ? null : { name: 'Shares', icon: ChartPie, second: `Average over ${quarterShares ? 'its newest quarter' : 'the year'}, with those it may still issue`, value: sharesWords(newest.dilutedShares) },
  ];
  return (
    <CompanyCard title="The figures used">
      <p className={SAYS}>{`Year to ${writtenDay(newest.periodEnd)}, filed ${writtenDay(value.filed ?? '')}, SEC EDGAR.`}</p>
      <ul>{rows.flatMap((row) => (row ? [<PlainRow key={row.name} tall lead={mark(row.icon)} name={row.name} second={row.second} value={row.value} />] : []))}</ul>
    </CompanyCard>
  );
}

/** The close at the end of each year its own past was read from, newest first. */
function PricesCard({ view }: { view: ShownView }) {
  const { periodEnd, pastRatios } = view.value;
  const { format } = priceLabels(view);
  return (
    <CompanyCard title="The prices used">
      <p className={SAYS}><Sentences plain headline={`Yahoo Finance, fiscal year-end closes through ${writtenDay(periodEnd ?? '')}.`} lines={['Prices are adjusted for splits.']} /></p>
      <ul>{[...pastRatios].reverse().map((year) => {
        const dated = year.closeDay && year.closeDay !== year.periodEnd ? `Close on ${writtenDay(year.closeDay)}` : null;
        const excluded = year.close !== null && year.sales === null && year.profit === null && year.freeCash === null;
        const second = [dated, excluded ? 'Excluded from historical multiples' : null].filter(Boolean).join(' · ');
        return <PlainRow key={year.periodEnd} tall lead={mark(Calendar)} name={writtenDay(year.periodEnd)} second={second || undefined} value={year.close === null ? 'Not known' : format(year.close)} />;
      })}</ul>
    </CompanyCard>
  );
}

function AnnualInputsCard({ view }: { view: ShownView }) {
  const years = view.historyYears;
  if (!years?.length) return null;
  const change = years.filter((year) => year.discontinuedOperations).at(-1)?.periodEnd;
  const money = (value: number | null) => value === null ? 'Unavailable' : `${value < 0 ? '-' : ''}${moneyWords(value)}`;
  return (
    <CompanyCard title="Historical filings and inputs">
      <ul className="grid gap-3">
        {[...years].reverse().map((year) => {
          const filing = year.filing;
          const url = filing ? edgarFilingUrl(view.cik == null ? null : String(view.cik), filing.accession) : null;
          const text = filing ? `${filing.form} filed ${writtenDay(filing.filed)}` : 'Filing unavailable';
          return (
            <li key={year.periodEnd} className="grid gap-1 border-t border-line pt-2">
              <p className="text-sub font-semibold text-ink">Year to {writtenDay(year.periodEnd)}</p>
              <p className={SMALL}>Sales {money(year.sales)} · Net income {money(year.netIncome)} · Free cash {money(year.freeCash)} · Stock pay {money(year.stockPay)}</p>
              {change && year.periodEnd <= change ? (
                <p className={SMALL}>{year.discontinuedOperations
                  ? <Sentences plain headline="SEC filings identify discontinued operations for this period." lines={['This year is excluded from valuation calculations.']} />
                  : 'This period predates the reported change in the business and is left out of the historical ranges.'}</p>
              ) : null}
              <p className={SMALL}>Diluted shares as filed {year.dilutedShares === null ? 'unavailable' : sharesWords(year.dilutedShares)} · {url ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-info underline">{text}</a> : text}</p>
            </li>
          );
        })}
      </ul>
    </CompanyCard>
  );
}

const ratio = (value: number | null) => (value === null ? '-' : value.toFixed(1));

/** The company beside the nearest of the similar ones: the price of each for a dollar of its sales and of its profit. */
function CompaniesCard({ view }: { view: FairValueView }) {
  const { own, named } = view.value.peers;
  const foot = companiesFoot(view);
  const compared = comparedOn(view);
  const each = compared.map((one) => MEASURE[one].toLowerCase());
  const what = `for each dollar of ${each.slice(0, -1).join(', of ')} and of ${each.at(-1)}`;
  // A third column leaves a long name little room on a 320px phone: the table is a size smaller, and every figure keeps
  // 8px clear of the one before it. On a phone size columns to the figures and wrap a long company name first.
  const three = compared.length > 2;
  const cell = `text-right tabular-nums ${three ? 'w-[1%] pl-[8px] sm:w-[72px]' : 'w-[64px]'}`;
  const row = (peer: PeerRow, name: string, mine = false) => (
    <tr key={peer.symbol} className={`border-t border-line ${mine ? 'font-semibold' : ''}`}>
      <th scope="row" className={`py-[6px] pr-[8px] text-left hyphens-auto [overflow-wrap:anywhere] sm:min-w-[100px] ${mine ? 'font-semibold' : 'font-normal'}`}>{name}</th>
      {compared.map((one) => <td key={one} className={cell}>{ratio(peer.priceTo[one])}</td>)}
    </tr>
  );
  return (
    <CompanyCard title="The similar companies">
      <p className={SAYS}>{`Price ${what}.`}</p>
      <div className="overflow-x-auto">
        <table data-room-for-names className={`w-full border-collapse text-ink ${three ? 'text-sub' : 'text-body'}`}>
          <caption className="sr-only">{`Price ${what}`}</caption>
          <thead>
            <tr className="align-bottom text-small text-ink-3"><td />{compared.map((one) => <th key={one} scope="col" className={`pb-[4px] font-normal ${cell}`}>{MEASURE[one]}</th>)}</tr>
          </thead>
          <tbody>
            {own ? row(own, view.name, true) : null}
            {named.map((peer) => row(peer, peer.name))}
          </tbody>
        </table>
      </div>
      <p className={`${ACROSS} pt-[12px] ${SAYS}`}><Sentences plain headline={foot[0]} lines={foot.slice(1)} /></p>
    </CompanyCard>
  );
}

/** The two closing lines: what this is not, and where the figures came from. */
const Closing = () => (
  <div className="grid content-start gap-[12px]">
    <p className={SAYS}><Sentences plain headline={ADVICE[0]} lines={[ADVICE[1]]} /></p>
    <SourceLine source="SEC EDGAR and Yahoo Finance" />
  </div>
);

const PAIR = 'grid gap-[12px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-x-[16px]';
/** One row of the laptop's two columns. On a phone its cards simply follow each other. */
const Pair = ({ left, right }: { left: ReactNode; right: ReactNode }) => (
  <div className={PAIR}>
    <div className="grid min-w-0 gap-[12px]">{left}</div>
    <div className="grid min-w-0 gap-[12px]">{right}</div>
  </div>
);

/**
 * "How this was worked out" (mockups/stock-fair-value-marks-v3.html, frames 2 to 2e and 4 to 4d): every range, every
 * assumption, every figure with its date, and the companies beside it. What was not used is not shown, so a company whose
 * cash flow has no range has no assumptions here.
 */
export function FairValueWorkings({ view }: { view: FairValueView }) {
  const companies = view.value.peers.named.length > 0 ? <CompaniesCard view={view} /> : null;
  const without = noEstimateWords(view);
  if (without || !isShown(view)) {
    const lost = view.value.state === 'none' && view.value.reason === 'loss';
    return (
      <div className="grid gap-[12px]">
        <CompanyCard title={TITLE}><p className={SAYS}><Sentences headline={NOT_ENOUGH} headlineClassName="text-ink" lines={without ?? []} /></p></CompanyCard>
        {lost ? companies : null}
        <SourceLine source={lost && companies ? 'SEC EDGAR and Yahoo Finance' : undefined} />
      </div>
    );
  }
  const price = view.value.price!;
  const { past, similar, flow } = groupsOf(view);
  const { day, subject, quote, format } = priceLabels(view);
  const { at } = scaleOf([past, similar, flow].flatMap((group) => group.rows.map((row) => row.line)), price, format);
  const assumed = view.value.cashFlowInputs !== null;
  const years = view.value.pastRatios.length > 1;
  const check = "Check the company's health and why the price moved.";
  return (
    <div className="grid gap-[12px]">
      <Pair
        left={
          <>
            <p className="text-body font-semibold text-ink">{countWords(view.value.count, quote, subject)}</p>
            <RangeKey fill={{ name: 'The range', tone: 'own' }} mark={`${day}, ${quote}`} />
            <GroupCard view={view} group={past} at={at} />
          </>
        }
        right={<><GroupCard view={view} group={similar} at={at} /><GroupCard view={view} group={flow} at={at} /></>}
      />
      {/* In a phone's order. On a laptop the assumptions sit beside the prices, and the figures beside the companies. */}
      <div className={PAIR}>
        {assumed ? <div className="min-w-0 lg:col-start-1 lg:row-start-1"><AssumptionsCard /></div> : null}
        <div className={`min-w-0 lg:col-start-1 ${assumed ? 'lg:row-start-2' : 'lg:row-start-1'}`}><FiguresCard view={view} /></div>
        {years ? <div className="min-w-0 lg:col-start-2 lg:row-start-1"><PricesCard view={view} /></div> : null}
        {companies ? <div className={`min-w-0 lg:col-start-2 ${years ? 'lg:row-start-2' : 'lg:row-start-1'}`}>{companies}</div> : null}
      </div>
      <AnnualInputsCard view={view} />
      <Pair left={assumed ? <Notice headline="Small changes in the assumptions move it a long way." lines={[check]} /> : <Notice headline={check} />} right={<Closing />} />
    </div>
  );
}
