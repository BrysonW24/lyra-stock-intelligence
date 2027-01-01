'use client';

import { useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { FootDays } from '@/components/ScreenKitCharts';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { shortDayWords, storiesWords } from '@/lib/news/words';
import { barScale, countedBars, nearestStop, type TalkBar } from '@/lib/news/talk';

/** "12 Nov", or "5 Nov to 11 Nov" for a week. */
export const barDays = (bar: TalkBar) => (bar.from === bar.to ? shortDayWords(bar.from) : `${shortDayWords(bar.from)} to ${shortDayWords(bar.to)}`);

/** The first, the middle and the last date along the foot. */
export const footOf = (bars: readonly TalkBar[]) => (bars.length < 3 ? [] : [bars[0]!.from, bars[Math.floor((bars.length - 1) / 2)]!.from, bars.at(-1)!.to].map(shortDayWords));

const spot = (place: number, of: number) => ((place + 0.5) / of) * 100;
/** Fewer bars are wider ones: a month's days, a year's weeks, three months' days. */
const thick = (of: number) => (of <= 31 ? [5, 6] : of <= 60 ? [3, 4] : [2, 3]) as [number, number];

/** Runs of bars that were not read, each one grey band. */
function gapsOf(bars: readonly TalkBar[]): Array<{ from: number; count: number }> {
  const gaps: Array<{ from: number; count: number }> = [];
  bars.forEach((bar, place) => {
    if (bar.stories !== null) return;
    const open = gaps.at(-1);
    if (open && open.from + open.count === place) open.count += 1;
    else gaps.push({ from: place, count: 1 });
  });
  return gaps;
}

/**
 * Stories as thin upright bars, as news-coverage-v3.html draws them: a quiet bar is faint, an unusual one is full with
 * its count over it, the usual is a dashed line, a day with none is a short grey tick, and a day that was not read is a
 * grey band. The one colour is the stock's own: a count is never green or red.
 *
 * A tap picks the nearest of `stops`, and a finger held down slides between them. The keys and a screen reader step
 * through the same ones, so nothing here needs aim.
 */
export function TalkBars({ bars, stops, at, onChoose, usual, label, tall = false, whole = false }: {
  bars: readonly TalkBar[];
  /** The places that can be picked, in order. */
  stops: readonly number[];
  at: number | null;
  onChoose: (place: number) => void;
  /** Left out where a bar is not a day, or there is no usual yet. */
  usual: number | null;
  /** What a screen reader hears for the picture. */
  label: string;
  tall?: boolean;
  /** The dark label says the date too, and a mouse over any bar shows it. */
  whole?: boolean;
}) {
  const [over, setOver] = useState<number | null>(null);
  const pointing = useRef(false);
  const { marks, top } = barScale(Math.max(usual ?? 0, ...bars.map((bar) => bar.stories ?? 0)));
  const y = (stories: number) => 100 - (stories / top) * 100;
  const x = (place: number) => spot(place, bars.length);
  const [thin, wide] = thick(bars.length);
  const line = (chosen: (bar: TalkBar, place: number) => boolean) =>
    bars.flatMap((bar, place) => (bar.stories && chosen(bar, place) ? [`M${x(place).toFixed(2)} 100 V${y(bar.stories).toFixed(2)}`] : [])).join(' ');
  const tip = over !== null && bars[over]?.stories != null ? over : at;
  const tipBar = tip === null ? null : bars[tip] ?? null;
  const placeUnder = (event: MouseEvent<HTMLInputElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    return area.width === 0 ? null : Math.min(bars.length - 1, Math.max(0, Math.floor(((event.clientX - area.left) / area.width) * bars.length)));
  };
  const choose = (stop: number | undefined) => {
    if (stop !== undefined && stop !== at) onChoose(stop);
  };
  const chooseUnder = (event: MouseEvent<HTMLInputElement>) => {
    const place = placeUnder(event);
    if (place !== null) choose(stops[nearestStop(stops, place)]);
  };
  const step = (by: number) => choose(stops[Math.min(stops.length - 1, Math.max(0, (at === null ? stops.length : stops.indexOf(at)) + by))]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -stops.length, End: stops.length }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    step(by);
  };
  // A screen reader's own step changes the value by one; a finger's is read from where it is, not from the browser's guess.
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!pointing.current) step(Number(event.target.value) > (at ?? bars.length) ? 1 : -1);
  };
  const onPointerMove = (event: PointerEvent<HTMLInputElement>) => {
    if (event.buttons === 1) chooseUnder(event);
    else if (whole && event.pointerType === 'mouse') setOver(placeUnder(event));
  };
  return (
    <div className={`pb-[24px] pr-[44px] ${whole ? 'pt-[24px]' : 'pt-[8px]'}`}>
      <div className={`relative isolate ${tall ? 'h-[96px] lg:h-[130px]' : 'h-[72px] lg:h-[110px]'}`} data-talk-bars={bars.length}>
        <svg role="img" aria-label={label} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {gapsOf(bars).map(({ from, count }) => (
            <rect key={from} data-not-read={count} x={((from / bars.length) * 100).toFixed(2)} y="0" width={((count / bars.length) * 100).toFixed(2)} height="100" className="fill-well" />
          ))}
          {marks.map((mark) => (
            <line key={mark} x1="0" x2="100" y1={y(mark).toFixed(2)} y2={y(mark).toFixed(2)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <path data-none d={bars.flatMap((bar, place) => (bar.stories === 0 ? [`M${x(place).toFixed(2)} 100 V97`] : [])).join(' ')} className="stroke-line-strong" strokeWidth={thin} vectorEffect="non-scaling-stroke" />
          <path data-quiet d={line((bar, place) => !bar.loud && place !== tip)} className="stroke-series-1" opacity={0.45} strokeWidth={thin} vectorEffect="non-scaling-stroke" />
          <path data-loud d={line((bar, place) => bar.loud || place === tip)} className="stroke-series-1" strokeWidth={wide} vectorEffect="non-scaling-stroke" />
          {usual === null ? null : <line data-usual={usual} x1="0" x2="100" y1={y(usual).toFixed(2)} y2={y(usual).toFixed(2)} className="stroke-ink-3" strokeWidth={1.5} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        </svg>
        {marks.map((mark) => (
          <span key={mark} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small tabular-nums text-ink-3" style={{ top: `${y(mark).toFixed(1)}%` }}>{mark}</span>
        ))}
        {countedBars(bars, tip).map((place) => (
          <span key={place} aria-hidden data-count={bars[place]!.stories} className={`absolute -translate-y-full text-small font-semibold leading-[1.2] tabular-nums text-ink ${x(place) > 97 ? '-translate-x-full' : x(place) < 3 ? '' : '-translate-x-1/2'}`} style={{ left: `${x(place).toFixed(2)}%`, top: `${y(bars[place]!.stories!).toFixed(1)}%` }}>{bars[place]!.stories}</span>
        ))}
        {/* The picture is `isolate`, so the label is over its bars and never over the row of jumps that stays in view. */}
        {/* The label of the picked bar never leaves the picture: it leans further to one side the nearer it is to that edge. */}
        {tipBar && tipBar.stories !== null ? (
          <span aria-hidden data-picked={tipBar.from} className="pointer-events-none absolute inset-x-0 z-20 flex" style={{ bottom: `min(calc(${((tipBar.stories / top) * 100).toFixed(1)}% + 4px), calc(100% - ${whole ? 18 : 14}px))` }}>
            <span className="basis-0" style={{ flexGrow: x(tip!) }} />
            <span className="flex-none whitespace-nowrap rounded-control bg-ink px-[8px] py-[2px] text-small leading-[1.3] tabular-nums text-panel">
              <b className="block font-semibold">{whole ? storiesWords(tipBar.stories) : tipBar.stories}</b>
              {whole ? barDays(tipBar) : null}
            </span>
            <span className="basis-0" style={{ flexGrow: 100 - x(tip!) }} />
          </span>
        ) : null}
        <FootDays days={footOf(bars)} />
        {stops.length > 1 ? (
          <>
            <input
              type="range"
              min={0}
              max={bars.length - 1}
              step={1}
              value={at ?? bars.length - 1}
              onChange={onChange}
              onKeyDown={onKeyDown}
              // A key press on the control arrives as a click with no place on the screen.
              onClick={(event) => (event.detail === 0 ? undefined : chooseUnder(event))}
              onPointerDown={() => { pointing.current = true; }}
              onPointerUp={() => { pointing.current = false; }}
              onPointerCancel={() => { pointing.current = false; }}
              onPointerMove={onPointerMove}
              onPointerLeave={() => { pointing.current = false; setOver(null); }}
              aria-label={whole ? 'Day to read' : 'Unusual day to read'}
              aria-valuetext={at !== null && bars[at] && bars[at].stories !== null ? `${storiesWords(bars[at].stories)}, ${barDays(bars[at])}` : 'None picked'}
              style={{ touchAction: 'pan-y' }}
              className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0"
            />
            <span aria-hidden className="pointer-events-none absolute -inset-[4px] rounded-control peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-focus" />
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The price on the same dates, right over the bars: one ink line, with a dot on each unusual day. The dot marks the date
 * and nothing more, so it is the bars' colour and never green or red. `closes` holds one close a bar, null where the
 * price was not read that far.
 */
export function PriceOverBars({ bars, closes, label }: { bars: readonly TalkBar[]; closes: ReadonlyArray<number | null>; label: string }) {
  const known = closes.filter((close) => close !== null);
  if (known.length < 2) return null;
  const marks = priceMarks(Math.min(...known), Math.max(...known));
  const [top, bottom] = [marks[0]!, marks.at(-1)!];
  const x = (place: number) => spot(place, bars.length);
  const y = (price: number) => ((top - price) / (top - bottom || 1)) * 100;
  const points = closes.flatMap((close, place) => (close === null ? [] : [[x(place).toFixed(2), y(close).toFixed(2)] as const]));
  const line = points.map((point) => point.join(' ')).join(' L');
  return (
    <div className="pb-[12px] pr-[44px] pt-[8px]">
      <div className="relative h-[104px] lg:h-[150px]" data-talk-price>
        <svg role="img" aria-label={label} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {marks.map((mark) => (
            <line key={mark} x1="0" x2="100" y1={y(mark).toFixed(2)} y2={y(mark).toFixed(2)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <path data-under d={`M${points[0]![0]} 100 L${line} L${points.at(-1)![0]} 100 Z`} className="fill-ink-3" opacity={0.1} />
          <path data-line d={`M${line}`} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {marks.map((mark) => (
          <span key={mark} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small tabular-nums text-ink-3" style={{ top: `${y(mark).toFixed(1)}%` }}>{markWords(mark, marks)}</span>
        ))}
        {bars.map((bar, place) => (bar.loud && closes[place] != null ? (
          <span key={bar.from} aria-hidden data-dot={bar.from} className="absolute h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-series-1" style={{ left: `${x(place).toFixed(2)}%`, top: `${y(closes[place]!).toFixed(1)}%` }} />
        ) : null))}
      </div>
    </div>
  );
}
