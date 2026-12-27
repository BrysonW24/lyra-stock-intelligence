/**
 * The pictures of "In the news", one company's page of its stories (mockups/holding-bad-press-v4-pictures.html). Each
 * card asks one question, answers it in a line, then draws it. The drawing's rules: a count, never good or bad; the
 * price on the same dates, never as a cause; a day not read is never a short bar. Figures only come in: the counting is
 * in lib/news/story-days.ts and usual-days.ts. The pictures that need a saved count for every day are in
 * InTheNewsBeside.tsx.
 *
 * Not drawn yet: what the stories are about, and which are original. Both need real headlines checked by hand first.
 */
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { HeadlineRow, ListCard, PlainRow } from '@/components/ScreenKit';
import { ChartKeys, ChartOutline, LinesChart, NumberDot } from '@/components/ScreenKitCharts';
import { ColumnKeys, ColumnsChart, columnScale } from '@/components/ScreenKitColumns';
import { SKELETON } from '@/components/phone/Figure';
import { newsPageHref } from '@/components/tickers/news-page-href';
import { formatPercent, formatSignedPercent } from '@/lib/format';
import { dayWords, shortDayWords, storiesWords } from '@/lib/news/against-usual';
import { LOUD_FROM, type Fade, type Outlet, type StoryDay } from '@/lib/news/story-days';
import { isUnusual, timesUsual, usualFigure, UNUSUAL_TIMES, type ShownDay } from '@/lib/news/usual-days';

const CARD = 'terminal-panel grid min-w-0 content-start gap-[8px] rounded-panel p-[16px]';
/** The kit's plots: `ColumnsChart` and `LinesChart` are 176px high with 48px at the right for their figures. */
const PLOT = 176 as const;

export function NewsCard({ title, answer, children }: { title: string; answer?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={title} className={CARD}>
      <h2 className="text-body font-[650] text-ink">{title}</h2>
      {answer ? <p className="text-body text-ink-2">{answer}</p> : null}
      {children}
    </section>
  );
}
export const Strong = ({ children }: { children: ReactNode }) => <b className="font-semibold text-ink">{children}</b>;
export const Small = ({ children }: { children: ReactNode }) => <p className="text-small leading-[1.4] text-ink-3">{children}</p>;

export const LABEL = 'text-xs font-semibold uppercase tracking-[0.08em] text-ink-3';

/** The days worth a number, in date order. One number a day, so the same day has the same dot in every picture. */
export function numberedDays(days: ReadonlyArray<{ day: string }>, ...marked: Array<{ day: string } | null>): Map<string, number> {
  const kept = days.filter((day) => marked.some((one) => one?.day === day.day));
  return new Map(kept.map((day, at) => [day.day, at + 1]));
}

/** The most days whose own bar is wide enough to press on a phone. */
const PRESSED_ON_BARS = 10;
const weekday = (day: string) => dayWords(day).split(' ')[0]!;

/**
 * 1. How loud is it? A bar a day; a tap on a day lists its stories. With a usual the answer is the last full day held
 * against it, and an ordinary day is drawn at half strength. Thirty bars are too narrow to press, so there the days whose
 * stories are kept have a row of their own under the chart.
 */
export function HowLoud({ symbol, days, peak, numbers, picked, usual, latest, notes }: {
  symbol: string;
  days: readonly ShownDay[];
  peak: StoryDay | null;
  numbers: ReadonlyMap<string, number>;
  picked: string | null;
  usual: number | null;
  /** The last full trading day read. */
  latest: StoryDay | null;
  /** What the page adds under the chart, a line each. */
  notes: readonly string[];
}) {
  const span = `these ${days.length} days`;
  const said = <Small>{notes.map((note) => <span key={note} className="block">{note}</span>)}</Small>;
  if (!peak) {
    return <NewsCard title="How loud is it?" answer={<><Strong>No stories</Strong> in {span}</>}><Small>{`Lyra found none it could be sure is about ${symbol}, ${dayWords(days[0]!.day)} to ${dayWords(days.at(-1)!.day)}.`}</Small></NewsCard>;
  }
  const total = days.reduce((sum, day) => sum + (day.stories ?? 0), 0);
  const { top, bottom } = columnScale(0, Math.max(peak.stories, usual ?? 0));
  const share = (stories: number) => ((top - stories) / (top - bottom)) * PLOT;
  const heard = days.map((day) => `${dayWords(day.day)} ${day.stories === null ? 'not read' : day.stories}${day.soFar ? ' so far' : ''}`).join(', ');
  const soFar = days.at(-1)!.soFar;
  const loudDays = days.filter((day) => isUnusual(day.stories, usual));
  const onBars = days.length <= PRESSED_ON_BARS;
  const kept = days.filter((day) => day.kept);
  const press = (day: ShownDay) => ({
    href: newsPageHref(symbol, { day: day.day }),
    prefetch: false,
    'aria-current': day.day === picked || undefined,
    'aria-label': `${dayWords(day.day)}: ${storiesWords(day.stories ?? 0)}${day.soFar ? ' so far' : ''}`,
  });
  const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue';
  const tone = (day: ShownDay) => day.stories === null ? 'unread' as const : day.day === picked ? 'ink' as const : day.soFar ? 'quiet' as const : usual === null || isUnusual(day.stories, usual) ? 'plain' as const : 'soft' as const;
  const keys: ComponentProps<typeof ColumnKeys>['keys'] = [
    ...(usual === null ? [{ tone: 'plain' as const, says: 'A full day' }] : [...(loudDays.length > 0 ? [{ tone: 'plain' as const, says: 'Unusual day' }] : []), { tone: 'soft' as const, says: 'Usual day' }]),
    ...(soFar ? [{ tone: 'quiet' as const, says: 'So far that day' }] : []),
    ...(picked ? [{ tone: 'ink' as const, says: 'The day you picked' }] : []),
    ...(days.some((day) => day.stories === null) ? [{ tone: 'unread' as const, says: 'Not read' }] : []),
    ...(usual ? [{ tone: 'level' as const, says: `Its usual, ${usualFigure(usual)}` }] : []),
  ];
  return (
    <NewsCard
      title="How loud is it?"
      answer={usual !== null && latest
        ? <><Strong>{`${storiesWords(latest.stories)} on ${dayWords(latest.day)}`}</Strong>, {timesUsual(latest.stories, usual)}</>
        : peak.stories >= LOUD_FROM
          ? <><Strong>{storiesWords(peak.stories)}</Strong> on {dayWords(peak.day)}{peak.soFar ? ' so far' : ''}, the most of {span}</>
          : <><Strong>{storiesWords(total)}</Strong> in {span}</>}
    >
      <div className="relative pt-[24px]">
        <ColumnsChart
          columns={days.map((day) => ({ name: shortDayWords(day.day), value: day.stories, tone: tone(day) }))}
          label={`Stories about ${symbol} a day${usual === null ? '' : `, usually ${usualFigure(usual)}`}: ${heard}.`}
          level={usual ? { value: usual, name: `Its usual, ${usualFigure(usual)}`, inKey: true } : null}
          foot="ends"
        />
        {/* A day's whole column is its press area, from the numbers down to the foot: 26px wide or more on a 320 phone. */}
        <ul aria-label={onBars ? 'Pick a day' : undefined} aria-hidden={onBars ? undefined : true} className="absolute bottom-[24px] left-0 right-[48px] top-0 flex">
          {days.map((day) => (
            <li key={day.day} className="relative min-w-0 flex-1">
              {numbers.has(day.day) ? (
                <span className="pointer-events-none absolute left-1/2 -translate-x-1/2" style={{ top: share(day.stories ?? 0) + 2 }}>
                  <NumberDot number={numbers.get(day.day)!} />
                </span>
              ) : null}
              {onBars && day.kept && day.stories ? <Link {...press(day)} className={`absolute inset-0 rounded-control ${FOCUS}`} /> : null}
            </li>
          ))}
        </ul>
      </div>
      {keys.length > 1 ? <ColumnKeys label="What the bars mean" keys={keys} /> : null}
      {onBars ? null : (
        <>
          <p className={LABEL}>Open a day</p>
          {/* Five a row on a phone, where ten would each be about 22px wide: too narrow for "Wed", and for a finger. One row from 640px. */}
          <ul aria-label="Pick a day" className="grid grid-cols-5 gap-[4px] sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none">
            {kept.map((day) => {
              const inside = <><span className="block text-ink-3">{weekday(day.day)}</span><span className="block font-semibold tabular-nums">{Number(day.day.slice(8))}</span></>;
              const look = 'grid min-h-[44px] min-w-0 content-center justify-items-center rounded-control text-small leading-[1.3]';
              return (
                <li key={day.day}>
                  {day.stories
                    ? <Link {...press(day)} className={`${look} border text-ink hover:bg-well ${day.day === picked ? 'border-ink bg-well' : 'border-line-strong'} ${FOCUS}`}>{inside}</Link>
                    : <span className={`${look} text-ink-3`}>{inside}<span className="sr-only">: no stories</span></span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {notes.length > 0 ? said : null}
    </NewsCard>
  );
}

/** What a page with a usual says under a month with no unusual day. */
export const OTHERS_APPEAR = `The other pictures appear when a day has ${UNUSUAL_TIMES} times its usual, and at least ${LOUD_FROM} stories.`;

export interface PriceOver {
  own: Array<number | null>;
  indexName: string;
  index: Array<number | null> | null;
  /** The first unusual day of the rise on the chart, which the figures are measured from the close before. Null: from the first day drawn. */
  from: string | null;
  /** The picked day's own change, null when the market was shut or its close is not in. */
  onPicked: { own: number | null; index: number | null } | null;
}

const lastOf = (line: Array<number | null> | null) => line?.filter((value) => value !== null).at(-1) ?? null;
const percent = (value: number) => formatSignedPercent(value, 1);

/** 2. Did the price care? The price and its index over the same days. The dates are shared; nothing says one moved the other. */
export function DidThePriceCare({ symbol, days, price, numbers, picked, unusual }: {
  symbol: string;
  days: readonly string[];
  price: PriceOver | 'unread' | null;
  numbers: ReadonlyMap<string, number>;
  picked: string | null;
  /** The unusual days, shaded behind the line. */
  unusual: ReadonlySet<string>;
}) {
  const title = 'Did the price care?';
  if (price === 'unread') return <NewsCard title={title}><p className="text-sub text-ink-2">Its daily closes could not be read just now, so the chart is missing, not empty.</p></NewsCard>;
  if (!price) return null;
  const own = lastOf(price.own)!;
  const index = lastOf(price.index);
  // The line runs from the first day, so the last day with a figure is where it ends.
  const ended = days.filter((_, at) => price.own[at] !== null && price.own[at] !== undefined).at(-1)!;
  const place = picked ? days.indexOf(picked) : -1;
  // The numbers are the bars' own, on the same days. A day with no close yet keeps its number on the bars alone.
  const pins = days.flatMap((day, at) => (numbers.has(day) && typeof price.own[at] === 'number' ? [{ name: symbol, at, number: numbers.get(day)!, day }] : []));
  const way = Math.round(own * 10) === 0 ? 'No change' : `${own > 0 ? 'Up' : 'Down'} ${formatPercent(Math.abs(own), 1)}`;
  const words = `${percent(own)}${index === null ? '' : `, ${price.indexName} ${percent(index)}`}`;
  return (
    <NewsCard title={title} answer={price.from
      ? <><Strong>{way}</Strong> since the day before its first unusual day</>
      : <><Strong>{`${symbol} ${percent(own)}`}</Strong>{` to ${dayWords(ended)}, from the close before these days`}</>}
    >
      <div className="relative">
        {unusual.size > 0 ? (
          <span aria-hidden className="absolute left-0 right-[48px] top-0" style={{ height: PLOT }}>
            {days.map((day, at) => unusual.has(day) ? <span key={day} data-unusual-day={day} className="absolute inset-y-0 bg-series-1/[.12]" style={{ left: `${(at / days.length) * 100}%`, width: `${100 / days.length}%` }} /> : null)}
          </span>
        ) : null}
        {place >= 0 ? (
          <span aria-hidden className="absolute left-0 right-[48px] top-0" style={{ height: PLOT }}>
            <span data-picked-day className="absolute inset-y-0 w-[12px] -translate-x-1/2 rounded-[3px] bg-blue-tint" style={{ left: `${((place + 0.5) / days.length) * 100}%` }} />
          </span>
        ) : null}
        <div className="relative">
          <LinesChart
            inColumns
            pins={pins}
            lines={[{ name: symbol, slot: 0, points: price.own }]}
            index={price.index}
            days={[shortDayWords(days[0]!), shortDayWords(days.at(-1)!)]}
            label={`${symbol} ${words}, from the close before ${dayWords(price.from ?? days[0]!)} to ${dayWords(ended)}${pins.length > 0 ? `, with ${pins.map((pin) => `${pin.number} on ${dayWords(pin.day)}`).join(', ')}` : ''}.`}
          />
        </div>
      </div>
      <ChartKeys label="Lines in the chart" keys={[{ name: symbol, slot: 0, value: percent(own) }, ...(index === null ? [] : [{ name: price.indexName, slot: 'index' as const, value: percent(index) }])]} />
      {unusual.size > 0 ? <ColumnKeys label="What is shaded" keys={[{ tone: 'shade', says: 'Unusual day' }]} /> : null}
      {picked && price.onPicked ? (
        <p className="text-sub text-ink-2">
          {price.onPicked.own === null
            ? `${dayWords(picked)}: no close, as the market was shut or the day is not over.`
            : `${dayWords(picked)}: ${symbol} ${percent(price.onPicked.own)}${price.onPicked.index === null ? '' : `, ${price.indexName} ${percent(price.onPicked.index)}`}.`}
        </p>
      ) : null}
      <Small><span className="block">Same dates.</span><span className="block">That does not show one caused the other.</span></Small>
    </NewsCard>
  );
}

/** How many outlets have a row of their own. */
const OUTLETS = 5;

/** 3. Who is saying it? The outlets that ran the most, each opening its own stories. */
export function WhoIsSayingIt({ symbol, outlets, since }: { symbol: string; outlets: readonly Outlet[]; since: string }) {
  if (outlets.length === 0) return null;
  const total = outlets.reduce((sum, outlet) => sum + outlet.stories, 0);
  const rest = outlets.slice(OUTLETS);
  const most = outlets[0]!.stories;
  return (
    <ListCard
      title="Who is saying it?"
      sub={`${storiesWords(total)} from ${outlets.length} ${outlets.length === 1 ? 'outlet' : 'outlets'} since ${dayWords(since)}`}
      foot={['A story run by two outlets counts once for each.', 'Lyra cannot yet tell an original from a repeat.']}
    >
      {outlets.slice(0, OUTLETS).map((outlet) => (
        <PlainRow key={outlet.name} tall name={outlet.name} value={String(outlet.stories)} strong progress={outlet.stories / most} href={newsPageHref(symbol, { outlet: outlet.name })} chevron />
      ))}
      {rest.length > 0 ? (
        <PlainRow tall name={`${rest.length} more ${rest.length === 1 ? 'outlet' : 'outlets'}`} value={String(rest.reduce((sum, outlet) => sum + outlet.stories, 0))} strong href={newsPageHref(symbol, { all: true })} chevron />
      ) : null}
    </ListCard>
  );
}

/** 5. How did it spread? Different outlets so far, day by day, and the days it turned. Each of those days opens its stories. */
export function HowItSpread({ symbol, days, soFar, first, peak, second, numbers }: {
  symbol: string;
  days: readonly StoryDay[];
  /** Different outlets by the end of each day. */
  soFar: readonly number[];
  /** The first story Lyra read in these days, with its time in New York's words. Null when the rise began before them. */
  first: { outlet: string; day: string; when: string } | null;
  /** The loudest day and a second rise. One from before these days has no row, as its stories are no longer kept. */
  peak: StoryDay;
  second: StoryDay | null;
  numbers: ReadonlyMap<string, number>;
}) {
  const all = soFar.at(-1) ?? 0;
  const outlets = (count: number) => `${count} ${count === 1 ? 'outlet' : 'outlets'}`;
  const here = (day: StoryDay | null) => (day && days.some((one) => one.day === day.day) ? day : null);
  const [loudest, again] = [here(peak), here(second)];
  return (
    <NewsCard title="How did it spread?" answer={<><Strong>{outlets(all)}</Strong> by {dayWords(days.at(-1)!.day)}, from {soFar[0] ?? 0} on {first ? 'the first day' : dayWords(days[0]!.day)}</>}>
      <p className={LABEL}>Outlets that ran it</p>
      <LinesChart
        lines={[{ name: 'Outlets', slot: 0, points: [...soFar] }]}
        pins={days.flatMap((day, at) => (numbers.has(day.day) ? [{ name: 'Outlets', at, number: numbers.get(day.day)! }] : []))}
        days={[shortDayWords(days[0]!.day), shortDayWords(days.at(-1)!.day)]}
        format={String}
        label={`Different outlets so far: ${days.map((day, at) => `${dayWords(day.day)} ${soFar[at] ?? 0}`).join(', ')}.`}
      />
      {first || loudest || again ? <ul className="border-t border-line">
        {first ? <HeadlineRow number={numbers.get(first.day) ?? null} title={`First: ${first.outlet}`} href={newsPageHref(symbol, { day: first.day })} meta={`${first.when} in New York, the first Lyra read in these days`} /> : null}
        {loudest ? <HeadlineRow number={numbers.get(loudest.day) ?? null} title={`Peak: ${storiesWords(loudest.stories)}`} href={newsPageHref(symbol, { day: loudest.day })} meta={`${dayWords(loudest.day)}${loudest.soFar ? ' so far' : ''}, ${outlets(loudest.outlets)}`} /> : null}
        {again ? <HeadlineRow number={numbers.get(again.day) ?? null} title={`Second rise: ${storiesWords(again.stories)}`} href={newsPageHref(symbol, { day: again.day })} meta={`${dayWords(again.day)}${again.soFar ? ' so far' : ''}, ${outlets(again.outlets)}`} /> : null}
      </ul> : null}
    </NewsCard>
  );
}

/** Three quarters of a circle: the loudest day is the whole of it, the latest full trading day the part that is filled, and its usual an ink mark across it. */
function PeakRing({ share, usual }: { share: number; usual: number | null }) {
  const round = 2 * Math.PI * 42;
  const track = round * 0.75;
  const shown = Math.max(0, Math.min(1, share)) * track;
  const arc = (length: number, className: string) => (
    <circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" strokeDasharray={`${length.toFixed(2)} ${(round - length).toFixed(2)}`} transform="rotate(135 50 50)" className={className} />
  );
  const words = formatPercent(share * 100, 0);
  const turn = usual === null ? 0 : ((135 + Math.min(1, usual) * 270) * Math.PI) / 180;
  const at = (reach: number) => `${(50 + reach * Math.cos(turn)).toFixed(1)} ${(50 + reach * Math.sin(turn)).toFixed(1)}`;
  return (
    <span role="img" aria-label={`${words} of its loudest day`} className="relative block h-[108px] w-[108px] shrink-0 min-[375px]:h-[128px] min-[375px]:w-[128px]">
      <svg aria-hidden viewBox="0 0 100 100" className="block h-full w-full">
        {arc(track, 'stroke-track')}
        {shown > 0 ? arc(shown, 'stroke-series-1') : null}
        {usual === null ? null : <path data-usual-mark d={`M${at(35)} L${at(51)}`} fill="none" strokeWidth="2" className="stroke-ink" />}
      </svg>
      <span aria-hidden className="absolute inset-0 grid content-center justify-items-center text-small leading-[1.2] text-ink-3">
        <b className="text-title text-ink">{words}</b>
        of peak
      </span>
    </span>
  );
}

const FADE_WORDS = { faded: 'Yes', fading: 'A little', steady: 'Not yet' } as const;

const DAY_MS = 86_400_000;

/** 8. Is it fading? The latest full trading day beside the loudest day, and its usual where there is one. */
export function IsItFading({ peak, fade, usual }: { peak: StoryDay; fade: Fade; usual: number | null }) {
  if (fade.state === 'too-soon') {
    return (
      <NewsCard title="Is it fading?" answer={<Strong>Too soon to say</Strong>}>
        <p className="text-sub text-ink-2">{`No full trading day has passed since ${dayWords(peak.day)}, its loudest day.`}</p>
      </NewsCard>
    );
  }
  const { latest } = fade;
  const since = Math.round((Date.parse(latest.day) - Date.parse(peak.day)) / DAY_MS);
  // Still unusual: it has fallen from its loudest day, and is not over.
  const over = fade.state === 'faded' && isUnusual(latest.stories, usual) ? ', but not over' : '';
  const answer = usual === null
    ? ` ${storiesWords(latest.stories)} on ${dayWords(latest.day)}, from ${peak.stories}`
    : ` ${since} ${since === 1 ? 'day' : 'days'} since the peak`;
  return (
    <NewsCard title="Is it fading?" answer={<><Strong>{`${FADE_WORDS[fade.state]}${over}.`}</Strong>{answer}</>}>
      <div className="flex items-center gap-[12px] min-[375px]:gap-[16px]">
        <PeakRing share={fade.share} usual={usual === null ? null : usual / peak.stories} />
        <dl className="grid min-w-0 flex-1 gap-[8px] text-sub text-ink-2">
          {[[`Peak, ${dayWords(peak.day)}`, peak.stories], [dayWords(latest.day), latest.stories], ...(usual === null ? [] : [['Usual (mark)', usualFigure(usual)]])].map(([name, count]) => (
            <div key={name} className="flex items-center justify-between gap-[8px]">
              <dt className="min-w-0">{name}</dt>
              <dd className="font-semibold tabular-nums text-ink">{count}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Small><span className="block">The latest full trading day.</span><span className="block">Weekends and market holidays are quiet for every company, so they are not used.</span></Small>
    </NewsCard>
  );
}

/** The page's first two cards while the stories are read, as drawn: their questions, and the room their answers and pictures take, where the page will put them. */
export function InTheNewsLoading() {
  return (
    <div aria-busy="true" data-testid="in-the-news-loading" className="grid gap-[12px] lg:grid-cols-12 lg:gap-x-[16px]">
      <div className="grid min-w-0 gap-[12px] lg:col-span-8">
        {['How loud is it?', 'Did the price care?'].map((title) => (
          <NewsCard key={title} title={title} answer={<span aria-hidden className={`my-[2px] block h-[1.2em] w-4/5 ${SKELETON}`} />}>
            <ChartOutline tall={PLOT} />
          </NewsCard>
        ))}
      </div>
    </div>
  );
}
