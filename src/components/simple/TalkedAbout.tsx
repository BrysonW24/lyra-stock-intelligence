import { Newspaper } from 'lucide-react';
import { PlainRow, TickerRow } from '@/components/ScreenKit';
import { Spark } from '@/components/ScreenKitCharts';
import { SimpleSection } from '@/components/simple/SimpleSection';
import type { HomeWatchReasons } from '@/components/simple/read-watch-reasons';
import { companyLine } from '@/lib/home-words';
import { dayWords, NEWS_IS_A_COUNT, storiesWords, usualWords } from '@/lib/news/words';
import type { TalkedToday } from '@/lib/news/read-talk';
import type { DashboardData } from '@/types/scanner';

/** The names Home lists; the rest are on the radar, one tap from the last row. */
const SHOWN = 3;
/** The source of the counts, as Home's foot names it. */
const SOURCE = 'Stories: Finnhub';

/**
 * "Talked about more than usual" on Home (mockups/news-coverage-v3.html, frames 4 and 6b): the names whose last day was
 * unusual for them, furthest above their own usual first, with 30 days of counts beside each. The line is grey: more
 * stories is not good news and fewer is not bad. On a quiet day it says so. Nothing is drawn while nothing is counted.
 */
export function TalkedAbout({ talked, data }: { talked: TalkedToday | null; data: DashboardData }) {
  if (!talked) return null;
  const { names, counted, day } = talked;
  const shown = names.slice(0, SHOWN);
  const company = (symbol: string) => companyLine(data, symbol, data.signals.find((signal) => signal.symbol === symbol)?.companyName ?? data.tickers.find((ticker) => ticker.symbol === symbol)?.companyName ?? '');
  const sub = shown.length === 0 ? undefined : `${names.length > shown.length ? `${shown.length} of ${names.length}, each` : 'Each'} against its own usual · lines show 30 days`;
  return (
    <SimpleSection title="Talked about more than usual" icon={Newspaper} group="research" sub={sub} rows>
      <ul data-testid="talked-about">
        {shown.map(({ symbol, stories, usual, line }) => (
          <TickerRow key={symbol} symbol={symbol} company={company(symbol)} value={storiesWords(stories)} sub={usualWords(stories, usual)} href={`/tickers/${encodeURIComponent(symbol)}`} prefetch={false} spark={<Spark plain values={line} />} />
        ))}
        {shown.length === 0
          ? <PlainRow tall chevron name="No name today" second={`Each of the ${counted} is near its own usual`} href="/radar" />
          : <PlainRow tall chevron name="Open radar" second="Every name Lyra counts" href="/radar" />}
      </ul>
      <div className="pb-[12px] pt-[8px] text-xs text-ink-3">
        <p>{`${SOURCE}, ${dayWords(day)}`}</p>
        <p>{NEWS_IS_A_COUNT}</p>
      </div>
    </SimpleSection>
  );
}

/**
 * One plain reason more for a name already under Ones to watch: "In the news: 14 stories, usually 3". It never puts a
 * name on that list and never moves one: the list is made from prices, and only looks its names up here.
 */
export function withTalk(reasons: HomeWatchReasons, talked: TalkedToday | null): HomeWatchReasons {
  if (!talked?.names.length) return reasons;
  const bySymbol = { ...reasons.bySymbol };
  for (const { symbol, stories, usual } of talked.names) {
    const words = `${storiesWords(stories)}, ${usualWords(stories, usual)}`;
    bySymbol[symbol] = [...(bySymbol[symbol] ?? []), { short: `In the news: ${words}`, long: `In the news: ${storiesWords(stories)} on ${dayWords(talked.day)}, ${usualWords(stories, usual)} a day`, from: `Finnhub · ${dayWords(talked.day)}` }];
  }
  return { bySymbol, sources: [...reasons.sources, SOURCE] };
}
