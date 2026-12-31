import { insiderTradeCount, readDay } from '@/lib/ticker-more';
import { Sentences } from '@/components/Sentences';
import { LocalTime } from '@/components/LocalTime';
import { SourceLink } from '@/components/SourceLink';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import { otherForm4Lines } from '@/lib/sec/form4-codes';

const date = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const number = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

function printedDate(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Date not recorded';
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? "Date not recorded" : date.format(parsed);
}

export function InsiderFilingsPanel({ read }: { read: InsiderFilingsRead }) {
  const trades = read.status === 'available' ? insiderTradeCount(read) : '';
  // An old read speaks for the 90 days up to its own day, not up to today.
  const until = read.status === 'available' && read.old ? readDay(read.predictedAt) : '';
  const span = until ? `the 90 days to ${until}` : '90 days';
  return (
    <section aria-labelledby="ticker-form4" className="terminal-panel rounded-panel p-4">
      <h2 id="ticker-form4" className="text-sm font-semibold text-ink">Insider Form 4 trades</h2>
      {read.status === 'not-us' ? (
        <p className="mt-2 text-xs text-ink-3">Form 4 is a US filing and doesn’t apply to this listing.</p>
      ) : read.status === 'unclear' ? (
        <p className="mt-2 text-xs text-ink-3">Lyra couldn’t match this ticker to a single SEC record.</p>
      ) : read.status === 'unavailable' ? (
        <p className="mt-2 text-xs text-ink-3">Lyra couldn’t check the SEC filings for this stock just now.</p>
      ) : (
        <>
          <p className="mt-2 text-sm font-medium text-ink">
            {trades ? `${trades} in ${span}` : (read.notRead === 0 ? `No purchases or sales in ${span}.` : `No purchases or sales in the filings checked${until ? ` by ${until}` : ''}.`)}
          </p>
          {read.old ? <p className="mt-1 text-sm text-ink-2">Lyra has no newer read from the SEC.</p> : null}
          {read.notRead === undefined ? (
            <p role="status" className="mt-1 text-sm text-ink-2">This scan didn’t record how many filings it checked.</p>
          ) : read.notRead > 0 ? (
            <p role="status" className="mt-1 text-sm text-ink-2">
              <Sentences plain
                headline={`${read.notRead} Form 4 ${read.notRead === 1 ? 'filing was' : 'filings were'} not checked.`}
                lines={['Other trades may be missing.']}
              />
            </p>
          ) : null}
          <p className="mt-1 text-xs text-ink-3">
            {read.origin === 'sec' ? <>Read from SEC EDGAR <LocalTime iso={read.predictedAt} /></> : <>Read for the scan <LocalTime iso={read.predictedAt} /></>}
          </p>
          {trades && (
            <ul className="mt-2 divide-y divide-line">
              {read.filings.map((filing) => (
                <li className="py-2" key={filing.url}>
                  <p className="text-xs text-ink-3">Filed {printedDate(filing.filed)}</p>
                  <ul className="mt-1 space-y-1">
                    {filing.transactions.map((trade, index) => (
                      <li className="text-sm text-ink" key={`${filing.url}-${index}`}>
                        {printedDate(trade.date)} - {trade.side === 'buy' ? 'Bought' : 'Sold'} {number.format(trade.shares)} shares at {usd.format(trade.price_usd)} ({usd.format(trade.value_usd)})
                      </li>
                    ))}
                  </ul>
                  <SourceLink name="SEC EDGAR Form 4" href={filing.url} readAt={filing.read_at} className="max-w-full flex-wrap !text-xs" />
                  {!filing.read_at && <p className="text-xs text-ink-3">Source read time not recorded.</p>}
                </li>
              ))}
            </ul>
          )}
          <details className="mt-2 border-t border-line text-xs text-ink-2">
            <summary className="min-h-11 cursor-pointer py-3 font-medium focus-visible:outline-2 focus-visible:outline-blue-focus">
              Which trades count?
            </summary>
            <p><Sentences plain headline="Insiders can trade privately or on an exchange." lines={['Lyra checks up to six Form 4 filings over 90 days.']} /></p>
            <p className="mt-2">The totals exclude grants, option exercises, tax withholding and gifts.</p>
            <p className="mt-2">Lyra doesn’t read the options table, so option grants may be missing.</p>
            {read.other?.length ? (
              <>
                <p className="mt-2">Also in these filings, not counted:</p>
                <ul className="mt-1 space-y-1">
                  {otherForm4Lines(read.other).map((line) => <li key={line}>{line}</li>)}
                </ul>
              </>
            ) : null}
            {read.otherNotKept ? (
              <p className="mt-2">{`Lyra did not check ${read.otherNotKept} ${read.otherNotKept === 1 ? 'filing' : 'filings'} for these.`}</p>
            ) : null}
          </details>
        </>
      )}
    </section>
  );
}
