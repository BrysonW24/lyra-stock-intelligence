import { ChevronDown } from 'lucide-react';
import { Sentences } from '@/components/Sentences';
import type { CompanyResearch } from '@/lib/ai/company-research';

// Keep a direct price, chart, news or timing question short. In particular an annual change
// beside "why did the price fall?" can look like a causal explanation nobody established.
const BUSINESS = /\b(?:business|company doing|how (?:is|did) .+ (?:doing|perform)|accounts|annual report|fundamentals?|growing|growth|revenues?|sales|profits?|cash flow|what changed (?:at|for|in)|how does .+ compare|peers?|what does lyra have on record for)\b/i;
const OTHER = /\b(?:since|quarter\w*|announc\w+|news|today|tomorrow|forecast\w*|why|caus\w*|when|next|price|chart|my|portfolio|watchlist|order|buy|sell|shares? (?:rose|fell))\b/i;

/** Lead a business read with the company's own numbers. Never join two companies or two periods into one claim. */
export function BusinessLead({ entries, question }: { entries: CompanyResearch[]; question: string }) {
  // The stock page asks about a specific interval. The newest annual accounts can predate that interval.
  if (/^what (?:changed|is new) since/i.test(question)) {
    return entries.map(({ symbol, lines }) => {
      const results = lines.find((line) => line.sinceResults);
      return results ? (
        <div key={symbol} data-business-read className="border-b border-line pb-[12px] [overflow-wrap:anywhere]">
          <p className="font-semibold">{symbol} · {results.detail}</p>
          {results.more?.[0] && <p>{results.more[0]}</p>}
        </div>
      ) : null;
    });
  }
  if (!BUSINESS.test(question) || OTHER.test(question)) return null;
  return entries.map(({ symbol, lines }) => {
    // The filing precedes a provider snapshot. Prefer the dated price multiple over a score comparison.
    const business = lines.find((line) => line.business)?.business;
    if (!business) return null;
    const comparison = [...lines].reverse().find((line) => line.comparison)?.comparison;
    return (
      <div key={symbol} data-business-read className="grid min-w-0 gap-[8px] border-b border-line pb-[12px] [overflow-wrap:anywhere]">
        <div>
          <p className="font-semibold">{symbol} · {business.change}</p>
          <p>{business.context}</p>
          <p className="text-xs text-ink-3">{business.source}</p>
        </div>
        {comparison && (
          <div className="text-sub">
            <p><Sentences plain headline={comparison.text} lines={[comparison.others]} /></p>
            <p className="text-xs text-ink-3"><Sentences plain headline={comparison.source} lines={[comparison.othersSource]} /></p>
          </div>
        )}
      </div>
    );
  });
}

/** Source links come from stored records. The model cannot write a link or decide which records appear. */
export function ResearchNotes({ entry }: { entry: CompanyResearch }) {
  const from = entry.lines.flatMap((line) => line.from ?? []);
  return (
    <details className="group mt-[12px] border-t border-line text-sub text-ink">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-[8px] font-semibold">
        <span className="min-w-0 py-[8px]">
          Behind the read on {entry.symbol}
          {from.map((words) => <span key={words} className="block text-xs font-normal text-ink-2">{words}</span>)}
        </span>
        <ChevronDown aria-hidden size={16} className="shrink-0 group-open:rotate-180" />
      </summary>
      <dl className="grid gap-[12px] pb-[8px] [overflow-wrap:anywhere]">
        {entry.lines.map(({ title, detail, more, url }) => (
          <div key={title}>
            <dt className="font-semibold">{title}</dt>
            <dd className="text-ink-2"><Sentences plain headline={detail} lines={more} /></dd>
            {url && (
              <dd><a className="inline-flex min-h-[44px] items-center text-link underline" href={url} target="_blank" rel="noopener noreferrer" aria-label={'Open source for ' + title}>Open source</a></dd>
            )}
          </div>
        ))}
      </dl>
    </details>
  );
}
