'use client';

import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { EmptyState, ICON, TextAction } from '@/components/ScreenKit';
import { Spark } from '@/components/ScreenKitCharts';
import { Chips, Segmented } from '@/components/ScreenKitForms';
import { FUND_ANGLES, type FundAngle } from '@/lib/market/etf-list';
import type { FundFigures, FundList } from '@/lib/market/etf-figures';
import { dayLabel } from '@/lib/local-day';

type Market = 'all' | 'asx' | 'us';
type Order = 'fiveYears' | 'oneYear' | 'payout' | 'worstFall';

const ORDERS: { value: Order; label: string; under: string }[] = [
  { value: 'fiveYears', label: '5 years', under: 'a year' },
  { value: 'oneYear', label: '1 year', under: 'last year' },
  { value: 'payout', label: 'Payout', under: 'paid out' },
  { value: 'worstFall', label: 'Worst fall', under: 'from a high' },
];

const onAsx = (fund: FundFigures) => fund.symbol.endsWith('.AX');
const percent = (value: number | null, sign = true) => (value === null ? 'Too new' : `${sign && value > 0 ? '+' : ''}${value.toFixed(1)}%`);

/** The funds on show, the highest first. A fund too new for the figure comes last. */
export function fundsShown(funds: readonly FundFigures[], angle: FundAngle | 'all', market: Market, order: Order): FundFigures[] {
  return funds
    .filter((fund) => (angle === 'all' || fund.angle === angle) && (market === 'all' || (market === 'asx') === onAsx(fund)))
    .sort((a, b) => (b[order] ?? Number.NEGATIVE_INFINITY) - (a[order] ?? Number.NEGATIVE_INFINITY) || a.symbol.localeCompare(b.symbol));
}

function FundRow({ fund, order }: { fund: FundFigures; order: (typeof ORDERS)[number] }) {
  const value = fund[order.value];
  const tone = order.value === 'payout' || value === null || value === 0 ? 'text-ink' : value > 0 ? 'text-positive' : 'text-negative-soft';
  return (
    <li className="min-w-0 border-b border-line last:border-b-0">
      <details className="group/fund">
        <summary className="flex min-h-[60px] cursor-pointer list-none items-center gap-[10px] px-[16px] py-[6px] transition hover:bg-well [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{fund.symbol.replace('.AX', '')}</span>
            <span className="block break-words text-small text-ink-3">{fund.name}</span>
          </span>
          <Spark values={fund.line} />
          <span className="w-[72px] shrink-0 text-right">
            <span className={`block text-body font-semibold tabular-nums ${tone}`}>{percent(value, order.value !== 'payout')}</span>
            <span className="block text-small text-ink-3">{order.under}</span>
          </span>
          <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3 transition-transform group-open/fund:rotate-180" />
        </summary>
        <div className="px-[16px] pb-[8px]">
          <dl className="grid grid-cols-2 gap-x-[12px] gap-y-[8px]">
            {[
              ['Last year', percent(fund.oneYear)],
              ['3 years, yearly', percent(fund.threeYears)],
              ['5 years, yearly', percent(fund.fiveYears)],
              ['Paid out last year', percent(fund.payout, false)],
              ['Worst fall', percent(fund.worstFall)],
              ['Trades in', onAsx(fund) ? 'Australian dollars' : 'US dollars'],
            ].map(([name, words]) => (
              <div key={name} className="min-w-0">
                <dt className="text-small text-ink-3">{name}</dt>
                <dd className="text-sub font-semibold tabular-nums text-ink">{words}</dd>
              </div>
            ))}
          </dl>
          <TextAction label={`Open ${fund.symbol.replace('.AX', '')}`} href={`/tickers/${fund.symbol}`} />
        </div>
      </details>
    </li>
  );
}

/**
 * ETFs side by side (learn-ways-to-invest-v4.html): one kind of fund at a time, on either market, by what it returned,
 * what it paid out or how far it fell. Every figure is a past one, and the foot says so.
 */
export function EtfList({ list }: { list: FundList }) {
  const [angle, setAngle] = useState<FundAngle | 'all'>('all');
  const [market, setMarket] = useState<Market>('all');
  const [by, setBy] = useState<Order>('fiveYears');
  const order = ORDERS.find((item) => item.value === by)!;
  const shown = fundsShown(list.funds, angle, market, by);
  const last = list.funds.reduce((day, fund) => (fund.day > day ? fund.day : day), '');
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-[12px]">
      <Chips label="Kind of fund" oneRow value={angle} onChange={setAngle} options={[{ value: 'all', label: 'All' }, ...FUND_ANGLES.map(({ id, name }) => ({ value: id, label: name }))]} />
      <p className="text-sub text-ink-2">{FUND_ANGLES.find(({ id }) => id === angle)?.about ?? 'Open one to see all its figures.'}</p>
      <Segmented label="Market" value={market} onChange={setMarket} options={[{ value: 'all', label: 'Both' }, { value: 'asx', label: 'ASX' }, { value: 'us', label: 'US' }]} />
      <Segmented label="Show by" value={by} onChange={setBy} options={ORDERS.map(({ value, label }) => ({ value, label }))} />
      <section aria-label="Funds" className="terminal-panel rounded-panel">
        <h2 aria-live="polite" className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">{shown.length} {shown.length === 1 ? 'fund' : 'funds'}</h2>
        {shown.length ? <ul>{shown.map((fund) => <FundRow key={fund.symbol} fund={fund} order={order} />)}</ul> : <EmptyState icon={Search} line="No fund of this kind here" second="Choose Both to see the other market." />}
      </section>
      <p data-etf-foot className="px-[6px] text-center text-small leading-[1.6] text-ink-3">
        Past returns do not say what comes next.
        <br />
        Returns include payouts and the fund&apos;s own fee, but not tax or brokerage.
        <br />
        {list.missed ? <>{list.missed} could not be read just now.<br /></> : null}
        Prices: Yahoo Finance, to {dayLabel(last)}
      </p>
    </div>
  );
}
