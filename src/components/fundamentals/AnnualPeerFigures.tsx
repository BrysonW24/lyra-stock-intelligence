import { Sentences } from '@/components/Sentences';
import { OpeningRow } from '@/components/ScreenKitForms';
import { edgarFilingUrl } from '@/lib/investor-filings';
import { writtenDay } from '@/lib/local-day';
import type { AnnualPeers } from '@/lib/sec/annual-peers';

const pct = (value: number) => `${value.toFixed(1)}%`;

export function AnnualPeerFigures({ comparison }: { comparison: AnnualPeers | null }) {
  return (
    <section className="terminal-panel min-w-0 rounded-panel px-4">
      <ul>
        <OpeningRow name="Compare with industry peers" second={comparison?.industry ?? 'Data unavailable'}>
          {!comparison ? <p className="text-small text-ink-3">A comparable annual filing and an SEC industry record are needed.</p> : (
            <div className="grid gap-3 pb-3 text-small text-ink-2">
              <p><Sentences plain headline="US companies on the Company figures list in the same SEC industry." lines={["Fiscal year ends can differ by up to 92 days.", "Medians and ranges require three other companies with the measure."]} /></p>
              <dl className="grid gap-2">
                {comparison.measures.map(({ label, own, included, omitted, range }) => (
                  <div key={label} className="border-t border-line pt-2">
                    <dt className="font-semibold text-ink">{label}</dt>
                    <dd>
                      This company {own === null ? 'unavailable' : pct(own)} · {included} with figures
                      {range ? ` · Median ${pct(range.median)} · Range ${pct(range.low)} to ${pct(range.high)}` : ' · No median or range'}
                    </dd>
                    {omitted.length ? <dd className="break-words">Measure unavailable for {omitted.join(', ')}.</dd> : null}
                  </div>
                ))}
              </dl>
              {comparison.excluded.length ? (
                <ul aria-label="Excluded companies">
                  {comparison.excluded.map(({ symbols, reason }) => <li key={symbols}>{symbols} · {reason}</li>)}
                </ul>
              ) : null}
              {comparison.unclassified.length ? (
                <details><summary>Industry unavailable for {comparison.unclassified.length} listed tickers</summary><p className="break-words">{comparison.unclassified.join(', ')}</p></details>
              ) : null}
              {comparison.reports.length ? (
                <details>
                  <summary>Peer filings</summary>
                  <ul>
                    {comparison.reports.map(({ symbol, cik, periodEnd, readAt, filing }) => {
                      const url = edgarFilingUrl(String(cik), filing.accession);
                      const words = `${symbol} · Year to ${writtenDay(periodEnd)} · ${filing.form} filed ${writtenDay(filing.filed)}`;
                      return <li key={symbol}>{url ? <a className="text-blue-info underline" href={url} target="_blank" rel="noopener noreferrer">{words}</a> : words} · Read {writtenDay(readAt.slice(0, 10))}</li>;
                    })}
                  </ul>
                </details>
              ) : null}
              <p>SEC EDGAR · Industry record read {writtenDay(comparison.industryReadAt.slice(0, 10))}</p>
            </div>
          )}
        </OpeningRow>
      </ul>
    </section>
  );
}
