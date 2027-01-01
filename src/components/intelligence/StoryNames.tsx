'use client';

import { PlainRow, TickerRow } from '@/components/ScreenKit';
import { oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import { LineRoom, LinedList } from '@/components/radar/LinedList';
import { useScanLines } from '@/components/radar/useScanLines';
import type { NamePrice } from '@/components/intelligence/story-moves';
import { nameHref } from '@/components/intelligence/story-words';
import type { ScanLines } from '@/lib/watch-lines';

/**
 * The names in an opened story, as explore-intelligence-v3.html draws them: each with its price, the day's move and its
 * last 30 days on one scale. The lines join the rows once they are read. `more` is the last row, the way to every name.
 */
export function StoryNames({ tickers, companies, prices, lines, more }: {
  tickers: readonly string[];
  companies: Record<string, string>;
  prices: Record<string, NamePrice>;
  /** Each name's last 30 days of closes, still being read when the page is drawn. Left out where none will come. */
  lines?: Promise<ScanLines>;
  more?: { label: string; href: string };
}) {
  const closes = useScanLines(lines);
  const drawn = new Map(tickers.flatMap((symbol) => (closes[symbol] ? [[symbol, percentFromStart(closes[symbol].closes)] as const] : [])));
  const range = oneScale([...drawn.values()]);
  return (
    <LinedList title="Names in this story" lines={Boolean(lines)} drawn={drawn.size > 0} range={range}>
      {tickers.map((symbol) => (
        <TickerRow
          key={symbol}
          symbol={symbol}
          company={companies[symbol]}
          href={nameHref(symbol)}
          value={prices[symbol]?.value}
          sub={prices[symbol]?.sub}
          subTone={prices[symbol]?.tone}
          spark={prices[symbol] && lines ? <LineRoom values={drawn.get(symbol)} range={range} /> : undefined}
        />
      ))}
      {more ? <PlainRow tall chevron name={more.label} href={more.href} /> : null}
    </LinedList>
  );
}
