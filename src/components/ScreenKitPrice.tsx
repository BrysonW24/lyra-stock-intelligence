/**
 * A price line with its prices down the right and the reader's levels dashed across it, as alerts-sheet-v3.html draws
 * "Moves since you added it". `LineChart` has no prices and one level; `LinesChart` always starts at nought, which a
 * price does not. It has no side padding, so it sits flush in a `Sheet` as it is.
 */
import { FootDays, PinShape, seriesLook, type PinKind, type SeriesSlot } from '@/components/ScreenKitCharts';

/** One of the reader's levels. A `name` ("+5%", "Added", 8 letters at most) is printed at its line, in the margin. */
export type PriceLevel = number | { price: number; name: string };
/** Prices an alert covers: everything from this price up, or everything from it down. */
export type AlertArea = { side: 'above' | 'below'; price: number };

/** The height of a line of words in the margin. */
const WORDS_HIGH = 16;

/** Moves words that would sit on each other apart, keeping their order and staying on the chart. In percent of its height, top first. */
function apart(places: number[], gap: number): number[] {
  const out = [...places];
  for (let at = 1; at < out.length; at += 1) out[at] = Math.max(out[at]!, out[at - 1]! + gap);
  for (let at = out.length - 1; at >= 0; at -= 1) out[at] = Math.min(out[at]!, at === out.length - 1 ? 100 : out[at + 1]! - gap);
  return out;
}

/**
 * The space between a price line and one price on one side of it, crossing where the line crosses. `x` takes a place
 * between two closes, so the shape meets the line exactly where it passes the price.
 */
function besideOf(prices: number[], level: number, side: 1 | -1, x: (place: number) => string, y: (price: number) => string): string {
  const spots: string[] = [];
  prices.forEach((price, place) => {
    const before = prices[place - 1];
    if (before !== undefined && (before - level) * (price - level) < 0) spots.push(`${x(place - 1 + (before - level) / (before - price))} ${y(level)}`);
    spots.push(`${x(place)} ${y((price - level) * side > 0 ? price : level)}`);
  });
  return `M${spots.join(' L')} L${x(prices.length - 1)} ${y(level)} L${x(0)} ${y(level)} Z`;
}

export function PriceChart({ points, marks, markWords, levels = [], alerts = [], days = [], label, short = false, mid = false, slot, against, pins = [] }: {
  /** Closes, oldest first. */
  points: number[];
  /**
   * Prices for the gridlines, top first (`priceMarks` in tickers/candles.ts). Work them out from the closes and the
   * levels together: a level outside them has no place on this chart and is not drawn.
   */
  marks: number[];
  markWords: (mark: number) => string;
  /**
   * The reader's levels, dashed. Pass only those switched on. Give a level its name to have it in the margin: a price
   * down the right makes way for a name it would sit on. A bare number has no name, so the rows under the chart name
   * it. The lines are silent: `label` says them.
   */
  levels?: PriceLevel[];
  /** Where an alert fires, shaded blue, so a reader sees the line enter it. Say so in words above the chart. */
  alerts?: AlertArea[];
  days?: string[];
  /** What a screen reader hears for the chart. */
  label: string;
  /** 72px high in place of 200, for the first view of a half-height sheet. Pass four gridlines at most. */
  short?: boolean;
  /** 176px high, as `LinesChart` is, on a page that draws both (portfolio-holding-v3.html). Not with `short`. */
  mid?: boolean;
  /**
   * The colour this name keeps on every picture, for the line and the dot where it ends, in place of green or red by
   * which way the price went. Then the line takes no side: nothing is washed under it, and `against` says ahead or behind.
   */
  slot?: SeriesSlot;
  /**
   * One price the line is measured against: the price paid. The space between the two is washed green where the line
   * is above it and red where it is below, in place of the wash under the line. Pass it as a level as well, to have it
   * dashed. A price outside the gridlines has no place here and washes nothing. Not with `alerts`.
   */
  against?: number;
  /**
   * Marks on the line, each at its place in `points`: the day of a buy, a sale or a dividend. They are silent shapes,
   * so `label` says them, and `PinKeys` under the chart names the shapes.
   */
  pins?: Array<{ at: number; kind: PinKind }>;
}) {
  const drawn = points.filter((point) => Number.isFinite(point));
  if (drawn.length < 2 || marks.length < 2) return null;
  const top = marks[0]!;
  const bottom = marks[marks.length - 1]!;
  const tall = short ? 72 : mid ? 176 : 200;
  const x = (place: number) => ((place / (drawn.length - 1)) * 100).toFixed(2);
  const y = (price: number) => (((top - price) / (top - bottom || 1)) * 100).toFixed(2);
  const last = drawn[drawn.length - 1]!;
  const up = last >= drawn[0]!;
  const inside = (price: number) => price <= top && price >= bottom;
  const shown = levels.map((level) => (typeof level === 'number' ? { price: level, name: '' } : level)).filter(({ price }) => inside(price));
  const gap = (WORDS_HIGH / tall) * 100;
  const named = shown.filter(({ name }) => name).sort((a, b) => b.price - a.price);
  const spots = apart(named.map(({ price }) => Number(y(price))), gap);
  const areas = alerts
    .map(({ side, price }) => {
      const edge = Math.min(100, Math.max(0, Number(y(price))));
      return side === 'above' ? { side, from: 0, high: edge } : { side, from: edge, high: 100 - edge };
    })
    .filter(({ high }) => high > 0);
  const line = drawn.map((price, place) => `${x(place)} ${y(price)}`).join(' L');
  const measured = against !== undefined && Number.isFinite(against) && inside(against) && areas.length === 0 ? against : null;
  const own = slot === undefined ? null : seriesLook(slot);
  return (
    <div className="pb-[24px] pr-[60px]">
      <div className={`relative ${short ? 'h-[72px]' : mid ? 'h-[176px]' : 'h-[200px]'}`} data-price-chart>
        <svg role="img" aria-label={label} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {areas.map(({ side, from, high }, place) => (
            <rect key={`${side}-${place}`} data-alert-area={side} x="0" width="100" y={from.toFixed(2)} height={high.toFixed(2)} className="fill-blue-tint" />
          ))}
          {marks.map((mark) => (
            <line key={mark} x1="0" x2="100" y1={y(mark)} y2={y(mark)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          {/* No wash under the line where alerts are shaded: two fills on one another say nothing. */}
          {measured !== null ? (
            <>
              <path data-wash="ahead" d={besideOf(drawn, measured, 1, x, y)} className="fill-positive" opacity={0.16} />
              <path data-wash="behind" d={besideOf(drawn, measured, -1, x, y)} className="fill-negative" opacity={0.16} />
            </>
          ) : areas.length > 0 || against !== undefined || own ? null : (
            <path data-wash d={`M${line} L100 100 L0 100 Z`} className={up ? 'fill-positive' : 'fill-negative'} opacity={0.1} />
          )}
          {shown.map(({ price }, place) => (
            <line key={`${place}-${price}`} data-level={price} x1="0" x2="100" y1={y(price)} y2={y(price)} className="stroke-ink-3" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
          ))}
          <path data-line d={`M${line}`} fill="none" className={own ? own.stroke : up ? 'stroke-positive' : 'stroke-negative'} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span aria-hidden className={`absolute left-full h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel ${own ? own.bg : up ? 'bg-positive' : 'bg-negative'}`} style={{ top: `${y(last)}%` }} />
        {pins.map(({ at, kind }, place) => {
          const price = drawn[at];
          return price === undefined ? null : (
            <span key={`${kind}-${at}-${place}`} aria-hidden data-pin={kind} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(at)}%`, top: `${y(price)}%` }}>
              <PinShape kind={kind} />
            </span>
          );
        })}
        {named.map(({ price, name }, place) => (
          <span key={`${name}-${price}`} data-level-name aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small font-semibold tabular-nums text-ink-2" style={{ top: `${spots[place]!.toFixed(2)}%` }}>
            {name}
          </span>
        ))}
        {marks.filter((mark) => spots.every((spot) => Math.abs(spot - Number(y(mark))) >= gap)).map((mark) => (
          <span key={mark} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small tabular-nums text-ink-3" style={{ top: `${y(mark)}%` }}>
            {markWords(mark)}
          </span>
        ))}
        <FootDays days={days} />
      </div>
    </div>
  );
}
