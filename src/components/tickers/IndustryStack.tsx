import { LogoTile } from '@/components/LogoTile';
import { SplitBar } from '@/components/ScreenKitCharts';
import { breadth, type Move } from '@/lib/market/moves';
import { breadthWords, moveText, stackOf } from './against-industry';

/**
 * Every company in the industry stacked by how far it moved, as stock-against-industry-v3.html draws it: a column a percentage
 * point, the stock ringed in blue and a dashed line at the middle of the others.
 */
export function IndustryStack({ symbol, mine, middle, others }: { symbol: string; mine: number; middle: number; others: Move[] }) {
  const { columns, joins, middleAt } = stackOf(symbol, mine, middle, others);
  return (
    <>
      <div role="img" aria-label={`${symbol} ${moveText(mine)}. The middle of ${others.length} others ${moveText(middle)}.`} data-industry-stack className="my-[4px]">
        <div className="relative grid min-h-[156px] grid-cols-6 items-end border-b border-line-strong pt-[8px]">
          <span data-middle className="absolute inset-y-0 border-l-2 border-dashed border-ink-3" style={{ left: `${middleAt.toFixed(1)}%` }} />
          {columns.map((column, at) => (
            <div key={joins[at] ?? 'last'} data-column={at} className="relative grid justify-items-center gap-[2px] pb-[3px]">
              {column.more ? <span className="grid h-[28px] min-w-[28px] place-items-center rounded-[8px] bg-well px-[4px] text-small font-semibold tabular-nums text-ink-2">+{column.more}</span> : null}
              {[...column.symbols].reverse().map((name) => (
                <span key={name} data-company={name} data-ringed={name === symbol || undefined} className={name === symbol ? 'relative z-10 rounded-[8px] ring-[3px] ring-blue' : undefined}>
                  <LogoTile symbol={name} size="tile" name={name} />
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="relative h-[20px]">
          {joins.map((join, at) => (
            <span key={join} className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap text-small tabular-nums text-ink-3" style={{ left: `${(((at + 1) / columns.length) * 100).toFixed(1)}%` }}>{join}</span>
          ))}
        </div>
      </div>
      <ul aria-label="In the picture" className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
        <li className="inline-flex min-h-[24px] items-center gap-[6px]">
          <span aria-hidden className="h-[12px] w-[12px] shrink-0 rounded-full border-2 border-blue" />
          <span className="font-semibold text-ink">{symbol}</span>
        </li>
        <li className="inline-flex min-h-[24px] items-center gap-[6px]">
          <span aria-hidden className="w-[16px] shrink-0 border-t-2 border-dashed border-ink-3" />
          Middle, {moveText(middle)}
        </li>
      </ul>
    </>
  );
}

/** How many of the others fell, stood still and rose: a bar and the same in words. */
export function IndustryBreadth({ others }: { others: Move[] }) {
  const counts = breadth(others);
  const words = breadthWords(counts);
  return (
    <>
      <SplitBar label={words} parts={[{ name: 'fell', share: counts.fell, tone: 'negative' }, { name: 'level', share: counts.level, tone: 'other' }, { name: 'rose', share: counts.rose, tone: 'positive' }]} />
      <p className="text-sub text-ink-2">{words}</p>
    </>
  );
}
