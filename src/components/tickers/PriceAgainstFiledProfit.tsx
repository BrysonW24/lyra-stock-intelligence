import { Sentences } from '@/components/Sentences';
import { sharesWords } from '@/components/tickers/candles';
import { usdShort } from '@/components/tickers/what-is-new';
import { industryWords } from '@/components/tickers/where-it-sits';
import { dayLabel, localDayIso, writtenDay } from '@/lib/local-day';
import type { IndustryPrice, LeftOut } from '@/lib/market/industry-price';
import { readIndustryPrice } from '@/lib/market/industry-price-read';
import { figuresAt, NO_FIGURE_WORDS, readCompanyValues, type CompanyValueRow } from '@/lib/sec/company-value';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { SignalRow, TickerSetting } from '@/types/scanner';

interface Asked {
  symbol: string;
  /** US dollars, and the day it is from (YYYY-MM-DD) when that is known. */
  price: number;
  priceDay: string | null;
  /** The supplier's name when its own P/E is printed above, so the two can be told apart. */
  supplier: string | null;
}

const times = (value: number) => value.toFixed(value >= 100 ? 0 : 1);
const dollars = (value: number) => `US$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** SEC's list of the company's yearly and quarterly reports, which the profit and the shares are read from. */
const reportsUrl = (symbol: string) =>
  `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(symbol)}&type=10-&dateb=&owner=include&count=10`;

/** "2 made no profit, 1 has only an old report and 1 has no figure". */
function leftOutWords({ loss, old, missing }: LeftOut): string {
  const parts = [
    loss ? `${loss} made no profit` : '',
    old ? `${old} ${old === 1 ? 'has' : 'have'} only an old report` : '',
    missing ? `${missing} ${missing === 1 ? 'has' : 'have'} no figure` : '',
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '';
}

/** The same figure for the other companies in its industry: their middle, and who is left out of it and why. */
export function industryLines(answer: IndustryPrice | 'none' | 'failed'): string[] {
  if (answer === 'none') return [];
  if (answer === 'failed') return ['The other companies in its industry did not load.'];
  const { industry, others, leftOut, spread } = answer;
  const words = industryWords(industry);
  if (!spread) return [`Too few others in ${words} have a figure to compare it with: ${others}, and Lyra needs five.`];
  const out = leftOut.loss + leftOut.old + leftOut.missing;
  return [
    `The middle of ${others} other companies Lyra scans in ${words} is ${times(spread.middle)}.`,
    ...(out ? [`${out} more ${out === 1 ? 'is' : 'are'} left out: ${leftOutWords(leftOut)}.`] : []),
  ];
}

/**
 * Lyra's own P/E with every figure that makes it, the one Radar's chart draws, under the supplier's. The two can differ,
 * so it says why. Nothing at all until the company's filings have been read.
 */
export function FiledProfitLines({ symbol, price, priceDay, supplier, row, industry = 'none', now }: Asked & { row: CompanyValueRow | undefined; industry?: IndustryPrice | 'none' | 'failed'; now: Date }) {
  if (!row || !(price > 0)) return null;
  const figure = figuresAt(price, row, now.getTime()).pricePerDollarOfProfit;
  const headline = figure.value === null
    ? 'Lyra has no P/E of its own from the SEC filings.'
    : `By its own SEC filings, the price is ${times(figure.value)} times a year of profit.`;
  const lines = figure.value === null
    ? [`${NO_FIGURE_WORDS[figure.reason]}.`]
    : [
        `That is ${dollars(price)} a share${priceDay ? ` on ${dayLabel(priceDay)}` : ''}, times ${sharesWords(Number(row.diluted_shares))} shares, divided by ${usdShort(Number(row.profit_usd))} of profit.`,
        `The profit is for ${writtenDay(figure.from)} to ${writtenDay(figure.to)}.`,
        ...industryLines(industry),
        ...(supplier ? [`The P/E above is from ${supplier}, which gives no price day or profit period, so the two can differ.`] : []),
      ];
  return (
    <section aria-label="Price against filed profit" className="mt-3 text-sub text-ink-2" data-testid="price-against-filed-profit">
      <Sentences headline={headline} lines={lines} headlineClassName="text-ink" />
      <p className="mt-1 text-xs text-ink-3">
        <a href={reportsUrl(symbol)} target="_blank" rel="noopener noreferrer" className="inline-block py-[calc((44px-1lh)/2)] -my-[calc((44px-1lh)/2)] underline">
          Its reports at SEC
        </a>
        , read {dayLabel(localDayIso(new Date(row.read_at)))}
      </p>
    </section>
  );
}

/** Server component: what the nightly job last read from the company's filings, at the price on the page. */
export async function PriceAgainstFiledProfit({ tickers, signals, ...asked }: Asked & { tickers: readonly TickerSetting[]; signals: readonly SignalRow[] }) {
  const rows = await readCompanyValues();
  const row = rows[asked.symbol];
  if (!row) return null;
  const now = new Date();
  const industry = await readIndustryPrice(await createSupabaseServerClient().catch(() => null), asked.symbol, tickers, signals, rows, now);
  return <FiledProfitLines {...asked} row={row} industry={industry} now={now} />;
}
