import type { ReactNode } from 'react';
import type { Line } from '@/lib/fair-value/estimate';
import { groupsOf, hasRange, pictureLabel, priceFormatter, priceLabels, type RangeRow, type ShownView } from './fair-value-words';

const percent = (share: number) => `${Number((Math.min(1, Math.max(0, share)) * 100).toFixed(1))}%`;
/** Keep a real gutter before the 134px origin. The two-pixel line can straddle that edge. */
const ROW = 'grid min-h-[22px] grid-cols-[130px_minmax(0,1fr)] items-center gap-x-[4px]';
const WORDS = 'absolute top-1/2 -translate-y-1/2 whitespace-nowrap leading-[18px]';
/**
 * Centre a price on its mark. The first label may extend into the empty space under the names
 * instead of moving into the next price. Reserve one digit of space between labels at the right edge.
 */
function over(words: string, at: number, following: string[] = []) {
  const room = following.reduce((total, label) => total + label.length + 1, words.length / 2 + 1);
  return { left: `min(${percent(at)}, calc(100% - ${room}ch))` };
}

/** Budget for selecting tick values. The gallery's extra padding leaves less room than the stock page. */
const A_CHARACTER = 0.053;
/** The prices that fit along the foot, from the left, leaving out one that would run into the last. */
function fitting(prices: number[], at: (value: number) => number, format: (price: number) => string): number[] {
  let taken = -1;
  let last = '';
  return prices.filter((price) => {
    const label = format(price);
    if (label === last) return false;
    const wide = label.length * A_CHARACTER;
    const from = Math.min(Math.max(at(price) - wide / 2, 0), 1 - wide);
    if (from < taken) return false;
    last = label;
    taken = from + wide + A_CHARACTER;
    return true;
  });
}

/**
 * One price scale for every range and the latest price: it starts at a round price at or under the lowest, and ends at the
 * highest. `marks` are the round prices printed along its foot, two or three of them, as one alone is no scale.
 */
export function scaleOf(lines: Line[], price: number, format = priceFormatter(lines, price)): { marks: number[]; at: (value: number) => number } {
  const ends = lines.flatMap((line) => (line.state === 'range' ? [line.low, line.high] : []));
  const low = Math.min(price, ...ends);
  const high = Math.max(price, ...ends);
  const size = 10 ** Math.floor(Math.log10(Math.max((high - low) / 2, high / 100)));
  const steps = [0.2, 0.5, 1, 2, 5, 10].map((times) => times * size);
  const start = (step: number) => Math.floor(low / step) * step;
  const widest = steps.findIndex((step) => (high - start(step)) / step < 3);
  // The roundest step first. Long prices (US$1,000) may leave room for only one of its marks, and then a finer step is used.
  const scales = steps.slice(0, widest + 1).reverse().map((step) => {
    const from = start(step);
    const span = high - from || step;
    const at = (value: number) => (value - from) / span;
    const round = Array.from({ length: Math.floor((high - from) / step + 1e-9) + 1 }, (_, count) => Number((from + count * step).toPrecision(12)));
    return { marks: fitting(round, at, format), at };
  });
  const fit = scales.find(({ marks }) => marks.length > 1);
  if (fit) return fit;
  // For a tight spread use both ends. The first label can extend into the empty
  // space under the names, and over() leaves a full digit between the two.
  const first = scales[0]!;
  const from = first.marks[0] ?? low;
  return format(from) === format(high) ? first : { marks: [from, high], at: first.at };
}

/**
 * Every range on one price scale with the latest price drawn through them all, as stock-fair-value-marks-v3.html has it: three
 * groups, a bar a range, and "No range" in words where there is none. A group with no range at all is one row. No middle is
 * marked on a bar, as a middle reads as the answer. The whole picture is one image to a screen reader.
 */
export function FairValueRanges({ view }: { view: ShownView }) {
  const price = view.value.price!;
  const groups = Object.values(groupsOf(view));
  const { day, quote, format } = priceLabels(view);
  const { marks, at } = scaleOf(groups.flatMap((group) => group.rows.map((row) => row.line)), price, format);
  const today = at(price);
  const now = `${day} ${quote}`;
  const labels = marks.map(format);
  const track = (inside: ReactNode) => <span className="relative block h-[10px]">{inside}</span>;
  // Use the wider side of the line and let the words wrap if necessary.
  const none = (
    <small
      data-no-range
      className={`relative block w-fit text-small leading-[14px] text-ink-3 ${today < 0.5 ? 'right-0 ml-auto text-right' : 'left-0'}`}
      style={{ maxWidth: `calc(${percent(Math.max(today, 1 - today))} - 3px)` }}
    >
      No range
    </small>
  );
  const bar = ({ line }: RangeRow) =>
    line.state === 'range' ? track(<span data-range className="absolute inset-y-0 min-w-[2px] rounded-full bg-series-1" style={{ left: percent(at(line.low)), width: percent(at(line.high) - at(line.low)) }} />) : none;
  return (
    <div role="img" aria-label={pictureLabel(view)} data-testid="fair-value-ranges" className="relative text-small text-ink-2">
      <p className={ROW}>
        <span />
        {track(<small data-today-words className={`${WORDS} -translate-x-1/2 text-small font-semibold text-ink`} style={over(now, today)}>{now}</small>)}
      </p>
      {groups.map((group, order) => {
        const alone = group.rows.length === 1 || !hasRange(group);
        return (
          <div key={group.key} data-range-group={group.key} className={order > 0 ? 'mt-[8px]' : ''}>
            <p className={ROW}>
              <b className="justify-self-start font-semibold leading-[14px] tracking-[-0.03em] text-ink">{group.title}</b>
              {alone ? bar(group.rows[0]!) : null}
            </p>
            {alone ? null : group.rows.map((row) => <p key={row.name} className={ROW}><span>{row.name}</span>{bar(row)}</p>)}
          </div>
        );
      })}
      <p className={ROW}>
        <span />
        {track(marks.map((mark, index) => (
          <small key={mark} data-foot-price className={`${WORDS} -translate-x-1/2 text-small text-ink-3`} style={over(labels[index]!, at(mark), labels.slice(index + 1))}>
            {labels[index]}
          </small>
        )))}
      </p>
      <span className="absolute bottom-[22px] left-[134px] right-0 top-[22px]">
        <span data-today className="absolute inset-y-0 ml-[-1px] w-[2px] bg-ink" style={{ left: percent(today) }} />
      </span>
    </div>
  );
}
