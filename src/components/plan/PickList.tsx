'use client';

import { LogoTile } from '@/components/LogoTile';
import { ListCard } from '@/components/ScreenKit';
import { SKELETON } from '@/components/phone/Figure';
import { Spark, lineRangeWords, oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import type { PlanSymbolContext } from '@/components/plan/TradePlanCard';
import { formatNumber, formatSharePrice, formatSignedPercent } from '@/lib/format';
import { tradeCurrency } from '@/lib/symbols';
import type { ScanLines } from '@/lib/watch-lines';

/** The day's move under a price, green or red ("+1.2%"). Nothing where the scan has none: it is never shown as nought. */
export function DayMove({ move }: { move?: number | null }) {
  if (move === undefined || move === null || !Number.isFinite(move)) return null;
  // The colour goes by the figure as printed: a move that reads 0.0% is neither up nor down.
  const printed = Math.round(move * 10);
  const look = printed > 0 ? 'text-positive' : printed < 0 ? 'text-negative-soft' : 'text-ink-2';
  return <span data-day-move className={`block font-mono text-sub font-semibold tabular-nums ${look}`}>{formatSignedPercent(move)}</span>;
}

/**
 * A card of names to plan, as desk-plan-b-v3.html draws them: each is led by its price and the day's move, with its last
 * 30 days as a small line beside them. The whole row opens the plan. The lines come after the names, so their room and
 * the words that name them are kept while there are none, and nothing moves when they arrive. Under 360px the lines go,
 * and so do their words.
 */
export function PickCard({ title, label, names, lines, onPick }: { title?: string; label: string; names: PlanSymbolContext[]; lines: ScanLines; onPick: (symbol: string) => void }) {
  const drawn = new Map(names.filter(({ symbol }) => lines[symbol]).map(({ symbol }) => [symbol, percentFromStart(lines[symbol]!.closes)]));
  const range = oneScale([...drawn.values()]);
  const span = (
    <span data-lines-span aria-hidden={drawn.size > 0 ? undefined : true} className="block max-[359px]:hidden">
      {drawn.size > 0 ? `Lines show 30 days${range ? `, ${lineRangeWords(range)}` : ''}` : '\u00a0'}
    </span>
  );
  const card = (
    <ListCard label={label} title={title} sub={span}>
      {names.map((item) => {
        const line = drawn.get(item.symbol);
        const currency = tradeCurrency(item.symbol);
        return (
          <li key={item.symbol} className="border-b border-line last:border-0">
            <button type="button" onClick={() => onPick(item.symbol)} data-name-row className="flex min-h-[52px] w-full items-center gap-[12px] py-2 text-left hover:bg-well">
              <LogoTile symbol={item.symbol} name={item.name} />
              <span className="min-w-0 flex-1 break-words">
                <b className="block text-body font-semibold">{item.symbol}</b>
                {item.name ? <span className="block text-xs text-ink-3">{item.name}</span> : null}
              </span>
              <span data-line-room className="flex h-[24px] w-[44px] shrink-0 max-[359px]:hidden">
                {line ? <Spark values={line} range={range} /> : null}
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-mono text-body font-semibold tabular-nums text-ink">{currency === 'unknown' ? formatNumber(item.close, 2) : formatSharePrice(item.close, currency)}</span>
                <DayMove move={item.move} />
              </span>
            </button>
          </li>
        );
      })}
    </ListCard>
  );
  // A page that is one list has its name in the page's header, so the card has no title and the words stand over it.
  return title ? card : <div className="grid gap-[4px]"><p className="text-xs text-ink-3">{span}</p>{card}</div>;
}

/** The reader's own names while this device is asked for them: grey outlines in the card's own shape, never an empty list. */
export function PickCardWaiting({ title }: { title: string }) {
  return (
    <section aria-label={title} aria-busy="true" className="terminal-panel rounded-panel px-[16px] pb-[16px]">
      <h2 className="pb-[4px] pt-[12px] text-body font-[650] text-ink">{title}</h2>
      <div aria-hidden className="grid gap-[12px]">
        {[0, 1, 2].map((row) => <span key={row} className={`block h-[36px] w-full ${SKELETON}`} />)}
      </div>
    </section>
  );
}
