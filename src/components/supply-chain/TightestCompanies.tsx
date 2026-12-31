import { RetryPrices } from '@/components/radar/RetryPrices';
import { TickerRow } from '@/components/ScreenKit';
import { HoldingTiles, TilesOutline, percentFromStart, type HoldingTile } from '@/components/ScreenKitCharts';
import type { RowCloses, RowClosesRead } from '@/components/radar/useRowCloses';
import { formatSignedPercent } from '@/lib/format';
import type { ThemeCompany } from '@/lib/world-radar';

/** Said when a price read fails: over prices already on the page, it says only some are missing. */
export const pricesNotRead = (somePriced: boolean) => `${somePriced ? 'Some prices' : 'Prices'} could not be read just now.`;

/** A company's small chart: how far it moved over the line, then its last close and that day's move. */
function tileOf(company: ThemeCompany, { price, line }: RowCloses): HoldingTile {
  const values = percentFromStart(line);
  const moved = values.at(-1);
  const drawn = values.length > 1 && typeof moved === 'number';
  return {
    symbol: company.symbol,
    company: company.name,
    since: drawn ? formatSignedPercent(moved) : 'No line yet',
    sinceTone: !drawn || moved === 0 ? 'flat' : moved > 0 ? 'up' : 'down',
    price: price.value,
    day: price.sub,
    dayTone: price.tone,
    values: drawn ? values : undefined,
    href: `/tickers/${company.symbol}`,
  };
}

/**
 * Who sits at the tightest link, as explore-supply-chain-v3.html draws them: a small chart each, with its price and the
 * day's move. A company with no closes is a row without a price, and so is every company when they cannot be read.
 */
export function TightestCompanies({ title, companies, closes }: { title: string; companies: ThemeCompany[]; closes: RowClosesRead }) {
  const priced = companies.filter(({ symbol }) => closes.rows[symbol]);
  const reading = closes.status === 'reading' && priced.length === 0 && companies.length > 0;
  const rest = reading ? [] : companies.filter(({ symbol }) => !closes.rows[symbol]);
  return (
    <section aria-label={title} aria-busy={reading || undefined} className="terminal-panel rounded-panel px-[16px] pb-[12px] pt-[12px]">
      <h2 className="text-body font-[650] text-ink">{title}</h2>
      {companies.length > 0 ? <p className="text-xs text-ink-3">A shared role does not establish a contract.</p> : null}
      {companies.length === 0 ? <p className="text-sub text-ink-2">The research names no company here.</p> : null}
      {reading || priced.length > 0 ? <p className="pb-[12px] text-xs text-ink-3">Lines show 30 days</p> : null}
      {reading ? (
        <>
          <span className="sr-only">Reading the prices</span>
          <TilesOutline count={companies.length} />
        </>
      ) : null}
      <HoldingTiles label={`${title}, charted`} tiles={priced.map((company) => tileOf(company, closes.rows[company.symbol]!))} />
      {rest.length > 0 ? (
        <ul>
          {rest.map((company) => (
            <TickerRow key={company.symbol} symbol={company.symbol} company={company.name} href={`/tickers/${company.symbol}`} prefetch={false} />
          ))}
        </ul>
      ) : null}
      {closes.status === 'failed' && companies.length > 0 ? <p role="status" className="pt-[8px] text-xs text-ink-3">{pricesNotRead(priced.length > 0)}</p> : null}
      {companies.length > 0 ? <RetryPrices again={closes.again} /> : null}
    </section>
  );
}
