import type { ReactNode } from 'react';
import type { Line } from '@/lib/fair-value/estimate';
import { groupsOf, hasRange, pictureLabel, sharePrice, type RangeRow, type ShownView } from './fair-value-words';

/** One price scale for every range and today's price: it starts at a round price at or under the lowest, and ends at the highest. */
export function scaleOf(lines: Line[], price: number): { marks: number[]; at: (value: number) => number } {
  const ends = lines.flatMap((line) => (line.state === 'range' ? [line.low, line.high] : []));
  const low = Math.min(price, ...ends);
  const high = Math.max(price, ...ends);
  // The smallest round step that leaves room for two or three prices along the foot.
  const size = 10 ** Math.floor(Math.log10(Math.max((high - low) / 2, high / 100)));
  const step = [1, 2, 5, 10, 20].map((times) => times * size).find((each) => (high - Math.floor(low / each) * each) / each < 3) ?? size * 50;
  const from = Math.floor(low / step) * step;
  const span = high - from || step;
  const marks = [0, 1, 2].map((count) => Number((from + count * step).toPrecision(12))).filter((mark) => mark <= high);
  return { marks, at: (value) => (value - from) / span };
}

const percent = (share: number) => `${Number((Math.min(1, Math.max(0, share)) * 100).toFixed(1))}%`;
const ROW = 'grid h-[22px] grid-cols-[122px_minmax(0,1fr)] items-center';
const WORDS = 'absolute top-1/2 -translate-y-1/2 whitespace-nowrap leading-[18px]';
/** Half the width of some 12px words. A digit is as wide as any letter of a price, so this is never too little. */
const half = (words: string) => `${words.length / 2}ch`;
/** Words centred on a place on the scale, held back at either end so they never leave it. */
const over = (words: string, at: number) => ({ left: `clamp(${half(words)}, ${percent(at)}, calc(100% - ${half(words)}))` });

/** A share of the scale one character of 12px words takes on a 320px phone, where the scale is at its narrowest. */
const A_CHARACTER = 0.048;
/** The prices along the foot, leaving out one that would run into the last. */
function footOf(marks: number[], at: (value: number) => number, today: number): Array<{ text: string; at: number }> {
  let taken = -1;
  return marks.flatMap((mark) => {
    const text = sharePrice(mark, today);
    const place = at(mark);
    const wide = text.length * A_CHARACTER;
    const from = Math.min(Math.max(place - wide / 2, 0), 1 - wide);
    if (from < taken) return [];
    taken = from + wide + A_CHARACTER;
    return [{ text, at: place }];
  });
}

/**
 * Every range on one price scale with today's price drawn through them all, as stock-fair-value-marks-v3.html has it: three
 * groups, a bar a range, and "No range" in words where there is none. A group with no range at all is one row. No middle is
 * marked on a bar, as a middle reads as the answer. The whole picture is one image to a screen reader.
 */
export function FairValueRanges({ view }: { view: ShownView }) {
  const price = view.value.price!;
  const groups = Object.values(groupsOf(view));
  const { marks, at } = scaleOf(groups.flatMap((group) => group.rows.map((row) => row.line)), price);
  const today = at(price);
  const now = `Today ${sharePrice(price, price)}`;
  // Words where a bar would be stay on the side of today's line that has the more room.
  const none = <small data-no-range className={`${WORDS} text-small text-ink-3 ${today < 0.5 ? 'right-0' : 'left-0'}`}>No range</small>;
  const bar = ({ line }: RangeRow) =>
    line.state === 'range' ? <span data-range className="absolute inset-y-0 min-w-[2px] rounded-full bg-series-1" style={{ left: percent(at(line.low)), width: percent(at(line.high) - at(line.low)) }} /> : none;
  const track = (inside: ReactNode) => <span className="relative block h-[10px]">{inside}</span>;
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
              <b className="whitespace-nowrap font-semibold text-ink">{group.title}</b>
              {alone ? track(bar(group.rows[0]!)) : null}
            </p>
            {alone ? null : group.rows.map((row) => <p key={row.name} className={ROW}><span>{row.name}</span>{track(bar(row))}</p>)}
          </div>
        );
      })}
      <p className={ROW}>
        <span />
        {track(footOf(marks, at, price).map((mark) => <small key={mark.text} data-foot-price className={`${WORDS} -translate-x-1/2 text-small text-ink-3`} style={over(mark.text, mark.at)}>{mark.text}</small>))}
      </p>
      <span className="absolute bottom-[22px] left-[122px] right-0 top-[22px]">
        <span data-today className="absolute inset-y-0 ml-[-1px] w-[2px] bg-ink" style={{ left: percent(today) }} />
      </span>
    </div>
  );
}
