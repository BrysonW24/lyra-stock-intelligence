'use client';

import { Landmark } from 'lucide-react';
import { DayMarkLine } from '@/components/DayMark';
import { LogoTile } from '@/components/LogoTile';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { Action, EmptyState, HeadlineFigure, IconTile, ListCard, TickerRow } from '@/components/ScreenKit';
import { DatesLine, Spark } from '@/components/ScreenKitCharts';
import { Chips, Segmented } from '@/components/ScreenKitForms';
import type { RowCloses, RowClosesRead } from '@/components/radar/useRowCloses';
import { AWARDS_KEPT_EACH, type GovAward } from '@/lib/gov-awards';
import { dayLabel } from '@/lib/local-day';
import { AMOUNT_MEANS, amountSays, amountWithCode, companiesIn, contractLine, contractsSaid, countOf, startWords, totalOf, usd, type Winner } from './award-figures';
import { awardTitle, companyOf, type AwardNames } from './awards-words';

const CARD = 'terminal-panel min-w-0 rounded-panel';
/** A card's own title and the quiet words under it, as `ListCard` draws them. */
const CARD_TITLE = 'px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink';

/** What a screen reader hears for the mark: "New, signed Tue 22 Dec". */
export const heardFor = (day: string) => `New, signed ${dayLabel(day)}`;

/** A dot for each contract on the day its work starts. Nothing where no contract has a day. */
function ContractDates({ awards, readAt }: { awards: GovAward[]; readAt?: string }) {
  const line = contractLine(awards, readAt);
  return line ? <DatesLine dots={line.dots.map((dot) => ({ ...dot, slot: 'other' as const }))} ticks={line.ticks} label={line.said} /> : null;
}

/** The money on record and when each contract starts, as explore-awards-v3.html opens the page. */
export function OnRecordCard({ awards, readAt, className = '' }: { awards: GovAward[]; readAt?: string; className?: string }) {
  const total = totalOf(awards);
  return (
    <div className={`${CARD} p-[16px] ${className}`}>
      <HeadlineFigure
        label="Contracts on record · United States"
        value={total === null ? 'Not reported' : usd(total)}
        sub={`${countOf(awards.length, 'contract')} · ${countOf(companiesIn(awards), 'company', 'companies')}`}
        note={<>One dot a contract, on the day its work starts.<br />Each small company&apos;s {AWARDS_KEPT_EACH} largest, active in the last two years.</>}
      />
      <p className="text-small text-ink-3">USAspending reports an award amount here without a separate ceiling or obligation breakdown: it is the {AMOUNT_MEANS}, and a contract&apos;s ceiling can be higher.</p>
      <ContractDates awards={awards} readAt={readAt} />
    </div>
  );
}

const lineOf = (row: RowCloses | undefined) => (row && row.line.length > 1 ? <Spark values={row.line} /> : undefined);
/** Under a card with prices: what its lines cover, or that the prices were not read. */
const NOT_READ = 'Prices could not be read just now.';
const SOME_NOT_READ = 'Some prices could not be read just now.';
/**
 * What a company's total adds up and leaves out, said once under its card. The ranking model's own figure is another
 * thing: the net of every contract change in two years, so it is named with its period (emerging-winner/words.ts).
 */
const TOTALS_ARE = [
  'Each total adds up reported award amounts.',
  'It covers only the contracts listed here, over their whole life.',
  'A contract won by a subsidiary under another name is not counted.',
];

/** Companies shown before "Show all". */
const FIRST_COMPANIES = 3;

/** Who is winning them: each company by its price and its move, with what its contracts come to. A row opens that company's contracts. */
export function WinnersCard({ winners, names, prices, all, onAll, onOpen }: { winners: Winner[]; names: AwardNames; prices: RowClosesRead; all: boolean; onAll: (all: boolean) => void; onOpen: (symbol: string) => void }) {
  const shown = winners.slice(0, all ? undefined : FIRST_COMPANIES);
  return (
    <div data-winners className="min-w-0">
      <ListCard
        title="Who is winning them"
        sub={shown.some(({ symbol }) => lineOf(prices.rows[symbol])) ? 'Lines show 30 days' : undefined}
        foot={TOTALS_ARE}
        actions={winners.length > FIRST_COMPANIES || prices.status === 'failed' ? (
          <>
            {/* The card draws its foot under its buttons, so what failed is said here, right over Try again. */}
            {prices.status === 'failed' ? (
              <div>
                <p className="text-small leading-[1.4] text-ink-3">{shown.some(({ symbol }) => prices.rows[symbol]) ? SOME_NOT_READ : NOT_READ}</p>
                <RetryPrices again={prices.again} />
              </div>
            ) : null}
            {winners.length > FIRST_COMPANIES ? <Action quiet wide onClick={() => onAll(!all)}>{all ? 'Show fewer' : `Show all ${winners.length} companies`}</Action> : null}
          </>
        ) : undefined}
      >
        {shown.map((winner) => {
          const row = prices.rows[winner.symbol];
          return (
            <TickerRow
              key={winner.symbol}
              symbol={winner.symbol}
              company={companyOf(winner.awards[0]!, names)}
              value={row?.price.value}
              sub={row?.price.sub}
              subTone={row?.price.tone ?? 'flat'}
              spark={lineOf(row)}
              reasons={[[winner.total === null ? '' : usd(winner.total), contractsSaid(winner)].filter(Boolean).join(' · '), names.themeName(winner.theme)]}
              onOpen={() => onOpen(winner.symbol)}
            />
          );
        })}
      </ListCard>
    </div>
  );
}

/** One contract in a list: what it is for, who won it, the day work starts and the amount. The whole row opens it. */
export function ContractRow({ award, names, signedOn, own = false, onOpen }: { award: GovAward; names: AwardNames; signedOn?: string; /** Under its company's own name, which it then leaves out. */ own?: boolean; onOpen: () => void }) {
  const symbol = award.tickers[0];
  return (
    <li className="border-b border-line last:border-0">
      <button type="button" data-award={award.id} data-fact-row onClick={onOpen} className={`flex min-h-[52px] w-full items-center gap-[12px] py-[12px] text-left hover:bg-well${signedOn ? ' flex-wrap' : ''}`}>
        {own ? null : symbol ? <LogoTile symbol={symbol} name={companyOf(award, names)} /> : <IconTile icon={Landmark} group="discover" row />}
        <span data-row-words className="min-w-0 flex-1 break-words">
          <span className="line-clamp-2 text-body font-semibold leading-[1.3] text-ink">{awardTitle(award, names)}</span>
          <span className="mt-[2px] block text-xs text-ink-3">{[own ? '' : symbol || award.agency, startWords(award)].filter(Boolean).join(' · ')}</span>
        </span>
        <span data-row-figure className="max-w-[36%] break-words text-right font-mono text-body font-semibold tabular-nums text-ink">{amountWithCode(award)}</span>
        {signedOn ? <DayMarkLine word="New" day={signedOn} heard={heardFor(signedOn)} /> : null}
      </button>
    </li>
  );
}

export type ContractOrder = 'largest' | 'newest';
/** Contracts shown before "Show all". */
const FIRST_CONTRACTS = 4;

/** Every contract, the largest or the newest first, for all themes or one. A theme with none says so and offers the rest. */
export function EveryContract({ awards, count, names, signed, order, onOrder, theme, themes, onTheme, all, onAll, onOpen, soFar, hasUnlisted, className = '' }: {
  /** In order, for the chosen theme. */
  awards: GovAward[];
  /** How many there are for every theme. */
  count: number;
  names: AwardNames;
  /** The day a contract was signed, by its record, where this week's list has it too. */
  signed: Map<string, string>;
  order: ContractOrder;
  onOrder: (order: ContractOrder) => void;
  /** '' is every theme. */
  theme: string;
  themes: string[];
  onTheme: (theme: string) => void;
  all: boolean;
  onAll: (all: boolean) => void;
  onOpen: (award: GovAward) => void;
  /** Not every company has been read, so a theme with none may still have one. */
  soFar: boolean;
  hasUnlisted?: boolean;
  className?: string;
}) {
  return (
    <section aria-label="Every contract" className={`${CARD} ${className}`}>
      <h2 className={CARD_TITLE}>Every contract</h2>
      {awards.length ? <p className="px-[16px] pb-[4px] text-xs text-ink-3">{amountSays(awards, ' for each')}</p> : null}
      <div className="grid min-w-0 grid-cols-1 gap-[12px] px-[16px] pb-[8px] pt-[4px]">
        <Segmented<ContractOrder> label="Order the contracts" value={order} onChange={onOrder} options={[{ value: 'largest', label: 'Largest' }, { value: 'newest', label: 'Newest' }]} />
        {themes.length ? (
          <Chips oneRow label="Theme" value={theme} onChange={onTheme} options={[{ value: '', label: 'All' }, ...themes.map((value) => ({ value, label: names.themeName(value) }))]} />
        ) : null}
      </div>
      {awards.length ? (
        <>
          <ul className="px-[16px]">
            {awards.slice(0, all ? undefined : FIRST_CONTRACTS).map((award) => <ContractRow key={award.id} award={award} names={names} signedOn={signed.get(award.source.url)} onOpen={() => onOpen(award)} />)}
          </ul>
          {awards.length > FIRST_CONTRACTS ? <div className="p-[16px]"><Action quiet wide onClick={() => onAll(!all)}>{all ? 'Show fewer' : `Show all ${awards.length}`}</Action></div> : null}
        </>
      ) : (
        <EmptyState
          icon={Landmark}
          group="discover"
          line={hasUnlisted ? `No ${names.themeName(theme)} contracts listed`
            : soFar ? `No ${names.themeName(theme)} contracts read so far` : `No ${names.themeName(theme)} contracts on record`}
          action={<Action quiet onClick={() => { onTheme(''); onAll(true); }}>Show all {count}</Action>}
        />
      )}
    </section>
  );
}

/** One company's contracts as dots on their days, over its price: "AMSC's contracts". The row opens its stock page where it has one. */
export function CompanyContractsCard({ winner, names, prices, readAt, hasStockPage }: { winner: Winner; names: AwardNames; prices: RowClosesRead; readAt?: string; hasStockPage: boolean }) {
  const { symbol, awards, total, empty = 0 } = winner;
  const row = prices.rows[symbol];
  const line = lineOf(row);
  const title = `${symbol}'s contracts`;
  return (
    <section aria-label={title} className={CARD}>
      <h2 className={CARD_TITLE}>{title}</h2>
      <p className="px-[16px] pb-[4px] text-xs text-ink-3">{[contractsSaid(winner), total === null ? '' : `${usd(total)} in reported award amounts`, line ? 'line shows 30 days' : ''].filter(Boolean).join(' · ')}</p>
      {empty > 0 ? <p className="px-[16px] pb-[4px] text-xs text-ink-3">{countOf(empty, 'more contract')} {empty === 1 ? 'has' : 'have'} no positive committed amount on record.</p> : null}
      <div className="px-[16px]"><ContractDates awards={awards} readAt={readAt} /></div>
      <ul className="px-[16px]">
        <TickerRow
          symbol={symbol}
          note={<span className="block text-xs text-ink-3">{hasStockPage ? 'Open the stock' : companyOf(awards[0]!, names)}</span>}
          value={row?.price.value}
          sub={row?.price.sub}
          subTone={row ? row.price.tone : undefined}
          spark={line}
          href={hasStockPage ? `/tickers/${encodeURIComponent(symbol)}` : undefined}
        />
      </ul>
      {/* The read is for every company on the page: this card says it failed only where its own price is missing. */}
      {prices.status === 'failed' && !row ? <p className="px-[16px] pb-[12px] text-xs text-ink-3">{NOT_READ}</p> : null}
      {prices.again && !row ? <div className="px-[16px]"><RetryPrices again={prices.again} /></div> : null}
    </section>
  );
}
