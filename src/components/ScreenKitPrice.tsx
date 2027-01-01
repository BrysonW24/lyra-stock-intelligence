/**
 * A price line with its prices down the right and the reader's levels dashed across it, as alerts-sheet-v3.html draws
 * "Moves since you added it". `LineChart` has no prices and one level; `LinesChart` always starts at nought, which a
 * price does not. It has no side padding, so it sits flush in a `Sheet` as it is.
 */
import type { ReactNode } from 'react';
import { FootDays, MarkWords, PinShape, seriesLook, type PinKind, type SeriesSlot } from '@/components/ScreenKitCharts';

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

export function PriceChart({ points, marks, markWords, levels = [], alerts = [], buys = [], days = [], label, short = false, tall, slot, against, pins = [], event, over }: {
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
  /**
   * Where the reader bought, each a place in the closes, drawn on the line as the kit's buy mark
   * (practice-calculators-b-v3.html, dollar-cost averaging). Marks closer than 4% of the width would sit on each
   * other, so the first stands for them. They are silent: `label` says them, and a key under the chart names the shape.
   */
  buys?: number[];
  days?: string[];
  /** What a screen reader hears for the chart. */
  label: string;
  /** 72px high in place of 200, for the first view of a half-height sheet. Pass four gridlines at most. */
  short?: boolean;
  /**
   * The one day the page is about, as explore-findings-v3.html marks the day a finding was made: an ink dot on the line
   * with its words beside it ("11 Dec" over "Contract"). `at` is its place in `points`: the first close on or after the
   * day, while the title keeps the true day. Leave it out for a day before the first point or after the last: a dot is
   * never moved to an edge. None is drawn where that close is missing. It is silent, so say the day in `label`. With a
   * `kind` it is that kind's own shape in place of the dot, as explore-flows-v3.html rings the day an insider bought:
   * leave that day out of `pins`.
   */
  event?: { at: number; title: string; detail?: string; kind?: PinKind };
  /** The height in pixels where the page draws it lower than 200, as `ChartOutline` has it. Not with `short`. */
  tall?: 112 | 176;
  /**
   * The line's colour, in place of green or red by which way the price went: the series colour a name keeps on every
   * picture, or 'own' for ink, the word `ChartKeys` uses for the same line. Then the line takes no side. Nothing is
   * washed under a series colour, and under ink the wash is the kit's one neutral grey.
   */
  slot?: SeriesSlot | 'own';
  /**
   * One price the line is measured against: the price paid. It is dashed as a level is, and the space between the two
   * is washed green where the line is above it and red where it is below, in place of any wash under the line. A price
   * outside the gridlines has no place here: it is not drawn and washes nothing. Not with `alerts`.
   */
  against?: number;
  /**
   * Marks on the line, each at its place in `points`: the day of a buy, a sale or a dividend. One whose own close is
   * missing is left out, and never moved to another day. They are silent shapes, so `label` says them, and `PinKeys`
   * under the chart names the shapes.
   */
  pins?: Array<{ at: number; kind: PinKind }>;
  /** Anything else drawn in the plot, placed by percent: a line's name beside it, or a control laid over the line. */
  over?: ReactNode;
}) {
  const drawn = points.filter((point) => Number.isFinite(point));
  if (drawn.length < 2 || marks.length < 2) return null;
  const top = marks[0]!;
  const bottom = marks[marks.length - 1]!;
  /** Where one of `points` is drawn once the gaps are left out. Null for a gap: a mark on it has no close to sit on. */
  const placeOf = (at: number) => (Number.isFinite(points[at]) ? points.slice(0, at).filter((point) => Number.isFinite(point)).length : null);
  const pixels = short ? 72 : tall ?? 200;
  const x = (place: number) => ((place / (drawn.length - 1)) * 100).toFixed(2);
  const y = (price: number) => (((top - price) / (top - bottom || 1)) * 100).toFixed(2);
  const last = drawn[drawn.length - 1]!;
  const up = last >= drawn[0]!;
  const inside = (price: number) => price <= top && price >= bottom;
  const shown = levels.map((level) => (typeof level === 'number' ? { price: level, name: '' } : level)).filter(({ price }) => inside(price));
  const gap = (WORDS_HIGH / pixels) * 100;
  const named = shown.filter(({ name }) => name).sort((a, b) => b.price - a.price);
  const spots = apart(named.map(({ price }) => Number(y(price))), gap);
  // Its place is counted before the gaps are dropped, so a missing close never moves it to another day.
  const eventPlace = event ? placeOf(event.at) : null;
  const marked = event && eventPlace !== null ? { ...event, left: Number(x(eventPlace)), down: Number(y(drawn[eventPlace]!)) } : null;
  const areas = alerts
    .map(({ side, price }) => {
      const edge = Math.min(100, Math.max(0, Number(y(price))));
      return side === 'above' ? { side, from: 0, high: edge } : { side, from: edge, high: 100 - edge };
    })
    .filter(({ high }) => high > 0);
  const line = drawn.map((price, place) => `${x(place)} ${y(price)}`).join(' L');
  const measured = against !== undefined && Number.isFinite(against) && inside(against) ? against : null;
  const dashed = [...shown.map(({ price }) => price), ...(measured === null ? [] : [measured])];
  const own = slot === undefined ? null : slot === 'own' ? { stroke: 'stroke-ink', bg: 'bg-ink' } : seriesLook(slot);
  // One wash at most, and none where alerts are shaded: two fills on one another say nothing.
  const under = areas.length > 0 || against !== undefined ? null : own === null ? (up ? 'fill-positive' : 'fill-negative') : slot === 'own' ? 'fill-ink-3' : null;
  const bought: number[] = [];
  for (const place of [...buys].sort((a, b) => a - b)) {
    if (!Number.isInteger(place) || place < 0 || place >= drawn.length) continue;
    const before = bought[bought.length - 1];
    if (before === undefined || (place - before) / (drawn.length - 1) >= 0.04) bought.push(place);
  }
  return (
    <div className="pb-[24px] pr-[60px]">
      <div className={`relative isolate ${short ? 'h-[72px]' : tall === 112 ? 'h-[112px]' : tall === 176 ? 'h-[176px]' : 'h-[200px]'}`} data-price-chart>
        <svg role="img" aria-label={label} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {areas.map(({ side, from, high }, place) => (
            <rect key={`${side}-${place}`} data-alert-area={side} x="0" width="100" y={from.toFixed(2)} height={high.toFixed(2)} className="fill-blue-tint" />
          ))}
          {marks.map((mark) => (
            <line key={mark} x1="0" x2="100" y1={y(mark)} y2={y(mark)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          {measured !== null && areas.length === 0 ? (
            <>
              <path data-wash="ahead" d={besideOf(drawn, measured, 1, x, y)} className="fill-positive" opacity={0.16} />
              <path data-wash="behind" d={besideOf(drawn, measured, -1, x, y)} className="fill-negative" opacity={0.16} />
            </>
          ) : under ? (
            <path data-wash d={`M${line} L100 100 L0 100 Z`} className={under} opacity={0.1} />
          ) : null}
          {dashed.map((price, place) => (
            <line key={`${place}-${price}`} data-level={price} x1="0" x2="100" y1={y(price)} y2={y(price)} className="stroke-ink-3" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
          ))}
          <path data-line d={`M${line}`} fill="none" className={own ? own.stroke : up ? 'stroke-positive' : 'stroke-negative'} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span aria-hidden className={`absolute left-full h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel ${own ? own.bg : up ? 'bg-positive' : 'bg-negative'}`} style={{ top: `${y(last)}%` }} />
        {pins.map(({ at, kind }, order) => {
          const place = placeOf(at);
          return place === null ? null : (
            <span key={`${kind}-${at}-${order}`} aria-hidden data-pin={kind} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(place)}%`, top: `${y(drawn[place]!)}%` }}>
              <PinShape kind={kind} />
            </span>
          );
        })}
        {bought.map((place) => (
          <span key={place} aria-hidden data-buy={place} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(place)}%`, top: `${y(drawn[place]!)}%` }}>
            <PinShape kind="buy" />
          </span>
        ))}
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
        {over}
        {marked ? (
          <>
            {marked.kind ? (
              <span aria-hidden data-event={marked.kind} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `${marked.left}%`, top: `${marked.down}%` }}>
                <PinShape kind={marked.kind} />
              </span>
            ) : (
              <span aria-hidden data-event className="absolute z-10 h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-ink" style={{ left: `${marked.left}%`, top: `${marked.down}%` }} />
            )}
            <MarkWords left={marked.left} down={marked.down} title={marked.title} detail={marked.detail} />
          </>
        ) : null}
      </div>
    </div>
  );
}
