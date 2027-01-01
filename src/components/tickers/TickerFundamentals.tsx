import { Sentences } from '@/components/Sentences';
import { formatSessionDay } from '@/lib/format';
import { getTickerFundamentals, type FundamentalsRead, type TickerFundamentals as Figures } from '@/lib/fundamentals-live';
import { writtenDay } from '@/lib/local-day';
import { sourceName } from '@/lib/price-context';
import { NO_FIGURE_WORDS, type ValueFigure } from '@/lib/sec/company-value';
import { panelClass, statCellClass, statLabelClass, statValueClass } from '@/lib/ui';
import { worthWords } from './where-it-sits';

interface Line {
  label: string;
  /** One plain sentence for a reader new to the term. */
  hint: string;
  value: string;
}

const pct = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
const plainPct = (value: number) => `${value.toFixed(1)}%`;
const times = (value: number) => `${value.toFixed(1)}x`;
const salesMultiple = (value: number) => value <= 0 ? 'Not meaningful' : value < 0.05 ? `${value.toPrecision(2)}x` : times(value);

/** A price-to-earnings figure only means something while the company earns: a loss makes it not meaningful. */
function earningsMultiple(value: number): string {
  if (value === 0) return 'Not meaningful';
  return value > 0 ? times(value) : 'Not meaningful (loss)';
}

/**
 * The figures the snapshot carries, in reading order, each with its plain meaning. Blanks are left out. A growth figure says
 * it is the supplier's: it names no filing and no last day, and the company's own yearly figure, below it, can be far from it.
 */
export function fundamentalsLines(f: Figures): Line[] {
  const supplied = `${sourceName(f.source?.name) ?? 'A data supplier'}'s figure, with no filing or end date:`;
  const lines: Array<Line | null> = [
    f.revenueGrowthPct !== null ? { label: 'Revenue growth', hint: `${supplied} sales over 12 months against the 12 before.`, value: pct(f.revenueGrowthPct) } : null,
    f.grossMarginPct !== null ? { label: 'Gross margin', hint: 'Of each dollar of sales, what is left after the cost of making it.', value: plainPct(f.grossMarginPct) } : null,
    f.operatingMarginPct !== null ? { label: 'Operating margin', hint: 'Of each dollar of sales, what is left after running the business.', value: plainPct(f.operatingMarginPct) } : null,
    f.epsGrowthPct !== null ? { label: 'Earnings growth', hint: `${supplied} earnings per share over 12 months against the 12 before.`, value: pct(f.epsGrowthPct) } : null,
    f.pe !== null ? { label: 'P/E', hint: 'Share price divided by the last 12 months of earnings per share.', value: earningsMultiple(f.pe) } : null,
    f.forwardPe !== null ? { label: 'Forward P/E', hint: 'Share price divided by the earnings expected over the next 12 months.', value: earningsMultiple(f.forwardPe) } : null,
    f.priceToSales !== null ? { label: 'Price / sales', hint: 'Market cap divided by the last 12 months of sales.', value: salesMultiple(f.priceToSales) } : null,
    f.evToEbitda !== null ? { label: 'EV / EBITDA', hint: 'Company value including debt, divided by operating earnings before non-cash costs.', value: f.evToEbitda > 0 ? times(f.evToEbitda) : 'Not meaningful' } : null,
  ];
  return lines.filter((line): line is Line => line !== null);
}

/** The company's size as "Where it sits" on the stock page gives it, and the day of its price. */
export interface CompanySize {
  figure: ValueFigure;
  priceDay: string | null;
  /** The listing whose price it is, when it is another of the company's. */
  listing?: string;
}

/** The one size a stock's pages give. With none, its place says why. */
function sizeLine({ figure, priceDay, listing }: CompanySize): Line {
  if (figure.value === null) return { label: 'Market cap', hint: `${NO_FIGURE_WORDS[figure.reason]}.`, value: 'Not known' };
  return {
    label: 'Market cap',
    hint: `${listing ? `${listing}'s` : 'Its'} price${priceDay ? ` on ${writtenDay(priceDay)}` : ''} times the shares it reported to SEC on ${writtenDay(figure.shares.date)}.`,
    value: worthWords(figure.value),
  };
}

/** The panel for a read that has already happened (pure, so it can be tested). */
export function FundamentalsPanel({ symbol, read, size }: { symbol: string; read: FundamentalsRead; size?: CompanySize | null }) {
  // Solo has no database and stores no company figures: say nothing rather than an empty panel.
  if (read.status === 'no_database') return null;
  const title = (
    <h2 id="fundamentals-title" className="text-sm font-semibold text-ink">
      Company figures
    </h2>
  );
  if (read.status !== 'ok') {
    return (
      <section className={`${panelClass} space-y-1 p-3`} aria-labelledby="fundamentals-title" data-testid="ticker-fundamentals">
        {title}
        <p className="text-[12px] text-ink-dim">
          {read.status === 'none' ? `No company figures are stored for ${symbol} yet.`
            : read.status === 'old' ? `The last company figures stored for ${symbol} are from ${writtenDay(read.day)}, too old to show.`
            : 'Company figures could not be read just now.'}
        </p>
      </section>
    );
  }
  const f = read.fundamentals;
  const day = formatSessionDay(f.snapshotDate);
  return (
    <section className={`${panelClass} space-y-2 p-3`} aria-labelledby="fundamentals-title" data-testid="ticker-fundamentals">
      {title}
      <p className="text-[12px] leading-snug text-ink-dim">
        <Sentences plain headline="Research context, not a reason on its own to act." lines={
          f.pe !== null || f.priceToSales !== null || f.forwardPe !== null || f.evToEbitda !== null
            ? ['The stored ratios have no exact price date or reporting period attached.'] : []
        } />
      </p>
      <dl data-stack className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[...(size ? [sizeLine(size)] : []), ...fundamentalsLines(f)].map((line) => (
          <div key={line.label} className={statCellClass}>
            <dt className={statLabelClass}>{line.label}</dt>
            <dd className={`${statValueClass} text-sm`}>{line.value}</dd>
            <dd className="mt-0.5 text-xs leading-snug text-ink-3">{line.hint}</dd>
          </div>
        ))}
      </dl>
      {f.ratiosNote ? <p className="text-xs leading-snug text-ink-3">{f.ratiosNote}</p> : null}
      <p className="break-words text-xs leading-snug text-ink-3" data-testid="fundamentals-source">
        {size ? 'Source of the other figures:' : 'Source:'}{' '}
        {f.source?.url ? (
          <a href={f.source.url} target="_blank" rel="noopener noreferrer" className="inline-block py-[calc((44px-1lh)/2)] -my-[calc((44px-1lh)/2)] underline">
            {f.source.name}
          </a>
        ) : (
          (f.source?.name ?? 'the nightly company-figures read')
        )}
        {day ? `, stored ${day}` : ''}
      </p>
    </section>
  );
}

/** Server component: reads the newest stored snapshot for the name and draws it. */
export async function TickerFundamentals({ symbol }: { symbol: string }) {
  const read = await getTickerFundamentals(symbol);
  return <FundamentalsPanel symbol={symbol.toUpperCase()} read={read} />;
}
