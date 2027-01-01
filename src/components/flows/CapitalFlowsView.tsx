'use client';

import { Sentences } from '@/components/Sentences';
import { useState } from 'react';
import { File } from 'lucide-react';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { Action, EmptyState, Notice, SourceLine, TickerRow } from '@/components/ScreenKit';
import { ChartKeys, DatesLine, oneScale, percentFromStart, PinKeys, SplitBar } from '@/components/ScreenKitCharts';
import { Chips, PageHeader } from '@/components/ScreenKitForms';
import { useOpenedRow } from '@/components/data/useOpenedRow';
import { readWords } from '@/components/filings/filings-words';
import { OPENED_COLUMN, useBeside } from '@/components/radar/Beside';
import { LinedList, LineRoom } from '@/components/radar/LinedList';
import { useRowCloses } from '@/components/radar/useRowCloses';
import { BOUGHT, SOLD } from '@/components/tickers/who-runs-it';
import type { InsiderFeed } from '@/lib/emerging-winner/flow';
import { howItWorks } from '@/lib/how-it-works-links';
import { DEFAULT_DAY_ZONE } from '@/lib/local-day';
import { didWords, MARK, rowsOf, thirtyDays, tradesOf, usd, whoWords, type InsiderTrade } from './insider-figures';
import { InsiderRowView } from './InsiderRowView';

const TITLE = 'Insiders and expansion';
const SUB = 'Who is buying, and who is building';
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'buy', label: 'Buys' },
  { value: 'sell', label: 'Sells' },
  { value: 'expansion', label: 'Expansion' },
];
const PAGE = 12;

/**
 * The last 30 days in two pictures: bought against sold by value, and a mark for each day either was filed. With filings
 * still unread (`partial`) it draws the ones that were, and its title says so.
 */
function ThirtyDaysCard({ trades, scanned, read, partial }: { trades: InsiderTrade[]; scanned: string; /** Whose filings were read. */ read: string; partial: boolean }) {
  if (partial && !trades.length) {
    return (
      <section aria-label="Insider filings in the last 30 days" className="terminal-panel min-w-0 rounded-panel p-[16px] pt-[12px]">
        <h2 className="text-body font-[650] text-ink">Insider filings in the last 30 days</h2>
        <p className="mt-[8px] text-sub text-ink-2"><Sentences plain headline="Some trades may be missing." lines={['Only the filings checked are shown.']} /></p>
        <p className="mt-[8px] text-xs text-ink-3">{read}</p>
      </section>
    );
  }
  const { bought, sold, dots, ticks, said } = thirtyDays(scanned, trades);
  const title = `${trades.length.toLocaleString('en-AU')} insider ${trades.length === 1 ? 'trade' : 'trades'} in ${partial ? 'the filings read' : '30 days'}`;
  // A side with no trade is left out while filings are unread: US$0 would say there was none.
  const sides = ([{ name: 'Bought', did: 'bought', slot: BOUGHT, ...bought }, { name: 'Sold', did: 'sold', slot: SOLD, ...sold }] as const).filter(({ count }) => count > 0 || !partial);
  return (
    <section aria-label={title} className="terminal-panel min-w-0 rounded-panel p-[16px] pt-[12px]">
      <h2 className="text-body font-[650] text-ink">{title}</h2>
      {trades.length ? (
        <>
          <p className="mb-[8px] text-xs text-ink-3">By value, then by the day filed</p>
          {/* Two series colours, never green and red: an insider's sale is not bad news. */}
          <SplitBar
            label={sides.map(({ value, did }) => `${usd(value)} ${did}`).join(', ')}
            parts={sides.map(({ name, value, slot }) => ({ name, share: value, tone: slot }))}
          />
          <div className="mt-[8px]">
            <ChartKeys label="By value" keys={sides.map(({ name, value, slot }) => ({ name, value: usd(value), slot }))} />
          </div>
          <DatesLine dots={dots} ticks={ticks} label={said} />
          <div className="flex flex-wrap items-center gap-x-[12px]">
            <PinKeys
              label="By the day filed"
              kinds={[...(bought.count ? [MARK.buy] : []), ...(sold.count ? [MARK.sell] : [])]}
              words={{ [MARK.buy]: `${bought.count} bought`, [MARK.sell]: `${sold.count} sold` }}
            />
            <span className="text-small text-ink-3">One mark for each day</span>
          </div>
        </>
      ) : null}
      {partial ? <p className="mt-[8px] text-sub text-ink-2">Some trades may be missing.</p> : null}
      <p className="mt-[8px] text-xs text-ink-3">{read}</p>
    </section>
  );
}

/**
 * Insiders and expansion as explore-flows-v3.html draws it: the last 30 days as a bar and a line of days, then the
 * trades, newest first, each led by its company's price. A row opens to the price with its days marked and the form
 * itself: a view of its own on a phone, and beside the list on a laptop. Every row is a trade from a stored SEC Form 4.
 * Expansion has no source, and says so.
 */
export function CapitalFlowsView({ feed = { status: 'empty' }, companies = {}, industries = {}, zone = DEFAULT_DAY_ZONE }: {
  feed?: InsiderFeed;
  /** Company name by ticker, from the scan. */
  companies?: Record<string, string>;
  /** Industry by ticker, from the scan list. */
  industries?: Record<string, string>;
  /** The reader's own zone, so the server and the phone write one read time. */
  zone?: string;
}) {
  const beside = useBeside();
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const ready = feed.status === 'ready' ? feed : null;
  const trades = ready ? tradesOf(ready.trades) : [];
  const all = rowsOf(trades);
  const rows = all.filter(({ side }) => filter === 'all' || side === filter);
  const { opened, open, close, list, view } = useOpenedRow(beside, rows.map(({ id }) => id));
  const openRow = opened ? all.find(({ id }) => id === opened) : undefined;
  // A row opened by its address can be further down than the first page, and is on the list beside it.
  const openAt = rows.findIndex(({ id }) => id === openRow?.id);
  const shown = rows.slice(0, Math.max(limit, Math.ceil((openAt + 1) / PAGE) * PAGE));
  const prices = useRowCloses(shown.map(({ symbol }) => symbol));

  const frame = 'mx-auto max-w-3xl space-y-3 pb-28 xl:max-w-none xl:pb-6';
  const header = (sub: string) => <PageHeader title={TITLE} sub={sub} backHref="/" />;
  if (feed.status === 'unavailable') {
    return (
      <div data-follows-text className={frame}>
        {header('Could not load')}
        <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
        <Action quiet wide onClick={() => window.location.reload()}>Try again</Action>
        <SourceLine words="Insider trades: SEC Form 4, no earlier read kept" href={howItWorks('insiders')} />
      </div>
    );
  }
  if (!ready) {
    return (
      <div data-follows-text className={frame}>
        {header(SUB)}
        <Notice headline="No data yet." lines={['Insider and expansion records are not connected.']} />
        <SourceLine words="Nothing is shown here until it is real" href={howItWorks('insiders')} />
      </div>
    );
  }

  // Lyra's own name for a scanned company, else the issuer's name as SEC lists it on the filing.
  const nameOf = (symbol: string) => companies[symbol] ?? trades.find((trade) => trade.symbol === symbol && trade.company)?.company;
  const openedView = (className: string) => openRow ? (
    <InsiderRowView key={openRow.id} row={openRow} trades={trades} notRead={ready.notReadBySymbol[openRow.symbol] ?? null} name={nameOf(openRow.symbol)} industry={industries[openRow.symbol]} zone={zone} onBack={close} view={view} className={className} />
  ) : null;
  if (openRow && !beside) return openedView('mx-auto max-w-3xl pb-28 xl:pb-6');

  const chips = <Chips label="Filter activity" value={filter} options={FILTERS} onChange={(next) => { setFilter(next); setLimit(PAGE); }} />;
  if (filter === 'expansion') {
    return (
      <div data-follows-text className={frame}>
        {header(SUB)}
        {chips}
        <section aria-label="Expansion" className="terminal-panel rounded-panel"><EmptyState icon={File} group="research" line="Expansion has no source yet" /></section>
        <SourceLine source="Insider trades are on the other tabs" href={howItWorks('insiders')} />
      </div>
    );
  }

  // Percent changes on one scale for the rows on screen, as on Today's scan.
  const drawn = new Map(shown.flatMap(({ symbol }) => {
    const line = prices.rows[symbol]?.line;
    return line && line.length > 1 ? [[symbol, percentFromStart(line)] as const] : [];
  }));
  const range = oneScale([...drawn.values()]);
  const read = readWords(ready.scanned, zone);
  const checked = ready.partial
    ? `The scan has complete records for ${ready.covered} of the ${ready.candidates} companies.`
    : `Filings read for ${ready.covered} of the ${ready.candidates} companies in the Rising names scan`;
  const priced = shown.some(({ symbol }) => prices.rows[symbol]);
  return (
    <div data-follows-text className={frame}>
      {header(SUB)}
      {chips}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-[16px]">
        {openedView(`${OPENED_COLUMN} xl:col-start-2 xl:row-span-2 xl:row-start-1`) ?? (
          <div className="min-w-0 xl:col-start-2 xl:row-start-1">
            <ThirtyDaysCard trades={trades} scanned={ready.scanned} partial={ready.partial} read={checked} />
          </div>
        )}
        <div ref={list} className="min-w-0 space-y-3 xl:col-start-1 xl:row-span-2 xl:row-start-1">
          {rows.length === 0 ? (
            <p role="status" className="text-sub text-ink-2">
              {ready.partial ? 'No matching trades could be confirmed from the available filings.' : 'No matching trades in the filings Lyra read.'}
            </p>
          ) : (
            <>
              <LinedList title="Newest first" lines drawn={drawn.size > 0} range={range}>
                {shown.map((row) => {
                  const price = prices.rows[row.symbol]?.price;
                  const did = didWords(row);
                  return (
                    <TickerRow
                      key={row.id}
                      symbol={row.symbol}
                      note={whoWords(row)}
                      value={price?.value}
                      sub={price?.sub}
                      subTone={price?.tone ?? 'flat'}
                      spark={<LineRoom values={drawn.get(row.symbol)} range={range} />}
                      reasons={[{ short: did, long: did, pin: MARK[row.side] }]}
                      picked={row.id === openRow?.id}
                      onOpen={() => open(row.id)}
                    />
                  );
                })}
              </LinedList>
              {prices.status === 'failed' ? <p role="status" className="text-xs text-ink-3">{shown.some(({ symbol }) => prices.rows[symbol]) ? 'Some prices could not be read just now.' : 'Prices could not be read just now.'}</p> : null}
              <RetryPrices again={prices.again} />
              {shown.length < rows.length ? <Action quiet wide onClick={() => setLimit(shown.length + PAGE)}>Show more trades</Action> : null}
            </>
          )}
        </div>
        {openRow ? null : (
          <div className="min-w-0 xl:col-start-2 xl:row-start-2">
            <SourceLine source={`Insider trades: SEC Form 4, by the day filed${read ? `, scanned ${read}` : ''}${priced ? ' · Prices: Yahoo Finance' : ''}`} href={howItWorks('insiders')} />
          </div>
        )}
      </div>
    </div>
  );
}
