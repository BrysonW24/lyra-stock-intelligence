/**
 * The pictures of "In the news", one company's page of its stories (mockups/holding-bad-press-v4-pictures.html). Each
 * card asks one question, answers it in a line, then draws it. The drawing's rules: a count, never good or bad; the
 * price on the same dates, never as a cause; a day not read is never a short bar. Figures only come in: the counting is
 * in lib/news/story-days.ts.
 *
 * Not drawn yet, because Lyra does not hold what they need: what the stories are about, its peers, what happened
 * before, and the usual day behind "unusual". They need a count saved every day, which is its own piece of work.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { HeadlineRow, ListCard, PlainRow } from '@/components/ScreenKit';
import { ChartKeys, ChartOutline, LinesChart, NumberDot } from '@/components/ScreenKitCharts';
import { ColumnKeys, ColumnsChart, columnScale } from '@/components/ScreenKitColumns';
import { SKELETON } from '@/components/phone/Figure';
import { newsPageHref } from '@/components/tickers/news-page-href';
import { formatPercent, formatSignedPercent } from '@/lib/format';
import { dayWords, shortDayWords, storiesWords } from '@/lib/news/against-usual';
import { LOUD_FROM, type Fade, type Outlet, type StoryDay } from '@/lib/news/story-days';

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
const Strong = ({ children }: { children: ReactNode }) => <b className="font-semibold text-ink">{children}</b>;
const Small = ({ children }: { children: ReactNode }) => <p className="text-small leading-[1.4] text-ink-3">{children}</p>;

/** The days worth a number, in date order. One number a day, so the same day has the same dot in every picture. */
export function numberedDays(days: readonly StoryDay[], ...marked: Array<StoryDay | null>): Map<string, number> {
  const kept = days.filter((day) => marked.some((one) => one?.day === day.day));
  return new Map(kept.map((day, at) => [day.day, at + 1]));
}

/** 1. How loud is it? A bar a day; a tap on one lists that day's stories. */
export function HowLoud({ symbol, days, peak, numbers, picked }: { symbol: string; days: readonly StoryDay[]; peak: StoryDay | null; numbers: ReadonlyMap<string, number>; picked: string | null }) {
  const total = days.reduce((sum, day) => sum + day.stories, 0);
  const span = `these ${days.length} days`;
  if (!peak) {
    return <NewsCard title="How loud is it?" answer={<><Strong>No stories</Strong> in {span}</>}><Small>{`Lyra found none it could be sure is about ${symbol}, ${dayWords(days[0]!.day)} to ${dayWords(days.at(-1)!.day)}.`}</Small></NewsCard>;
  }
  const { top, bottom } = columnScale(0, peak.stories);
  const share = (stories: number) => ((top - stories) / (top - bottom)) * PLOT;
  const heard = days.map((day) => `${dayWords(day.day)} ${day.stories}${day.soFar ? ' so far' : ''}`).join(', ');
  const soFar = days.at(-1)!.soFar;
  return (
    <NewsCard
      title="How loud is it?"
      answer={peak.stories >= LOUD_FROM
        ? <><Strong>{storiesWords(peak.stories)}</Strong> on {dayWords(peak.day)}{peak.soFar ? ' so far' : ''}, the most of {span}</>
        : <><Strong>{storiesWords(total)}</Strong> in {span}</>}
    >
      <div className="relative pt-[24px]">
        <ColumnsChart
          columns={days.map((day) => ({ name: shortDayWords(day.day), value: day.stories, tone: day.day === picked ? 'ink' : day.soFar ? 'quiet' : 'plain' }))}
          label={`Stories about ${symbol} a day: ${heard}.`}
          foot="ends"
        />
        {/* A day's whole column is its press area, from the numbers down to the foot: 26px wide or more on a 320 phone. */}
        <ul aria-label="Pick a day" className="absolute bottom-[24px] left-0 right-[48px] top-0 flex">
          {days.map((day) => (
            <li key={day.day} className="relative min-w-0 flex-1">
              {numbers.has(day.day) ? (
                <span className="pointer-events-none absolute left-1/2 -translate-x-1/2" style={{ top: share(day.stories) + 2 }}>
                  <NumberDot number={numbers.get(day.day)!} />
                </span>
              ) : null}
              {day.stories > 0 ? (
                <Link
                  href={newsPageHref(symbol, { day: day.day })}
                  prefetch={false}
                  aria-current={day.day === picked || undefined}
                  aria-label={`${dayWords(day.day)}: ${storiesWords(day.stories)}${day.soFar ? ' so far' : ''}`}
                  className="absolute inset-0 rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
                />
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      {soFar || picked ? (
        <ColumnKeys label="What the bars mean" keys={[{ tone: 'plain', says: 'A full day' }, ...(soFar ? [{ tone: 'quiet' as const, says: 'So far that day' }] : []), ...(picked ? [{ tone: 'ink' as const, says: 'The day you picked' }] : [])]} />
      ) : null}
      <Small>{`Lyra has no usual day for ${symbol} yet, so it cannot say if this is more than normal.`}</Small>
    </NewsCard>
  );
}

export interface PriceOver {
  own: Array<number | null>;
  indexName: string;
  index: Array<number | null> | null;
  /** The picked day's own change, null when the market was shut or its close is not in. */
  onPicked: { own: number | null; index: number | null } | null;
}

const lastOf = (line: Array<number | null> | null) => line?.filter((value) => value !== null).at(-1) ?? null;
const percent = (value: number) => formatSignedPercent(value, 1);

/** 2. Did the price care? The price and its index over the same days. The dates are shared; nothing says one moved the other. */
export function DidThePriceCare({ symbol, days, price, numbers, picked }: { symbol: string; days: readonly string[]; price: PriceOver | 'unread' | null; numbers: ReadonlyMap<string, number>; picked: string | null }) {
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
  const words = `${percent(own)}${index === null ? '' : `, ${price.indexName} ${percent(index)}`}`;
  return (
    <NewsCard title={title} answer={<><Strong>{`${symbol} ${percent(own)}`}</Strong>{` to ${dayWords(ended)}, from the close before these days`}</>}>
      <div className="relative">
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
            label={`${symbol} ${words}, from the close before ${dayWords(days[0]!)} to ${dayWords(ended)}${pins.length > 0 ? `, with ${pins.map((pin) => `${pin.number} on ${dayWords(pin.day)}`).join(', ')}` : ''}.`}
          />
        </div>
      </div>
      <ChartKeys label="Lines in the chart" keys={[{ name: symbol, slot: 0, value: percent(own) }, ...(index === null ? [] : [{ name: price.indexName, slot: 'index' as const, value: percent(index) }])]} />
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
export function WhoIsSayingIt({ symbol, outlets }: { symbol: string; outlets: readonly Outlet[] }) {
  if (outlets.length === 0) return null;
  const total = outlets.reduce((sum, outlet) => sum + outlet.stories, 0);
  const rest = outlets.slice(OUTLETS);
  const most = outlets[0]!.stories;
  return (
    <ListCard
      title="Who is saying it?"
      sub={`${storiesWords(total)} from ${outlets.length} ${outlets.length === 1 ? 'outlet' : 'outlets'}`}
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
  /** The first story Lyra read in these days, with its time in New York's words. */
  first: { outlet: string; day: string; when: string } | null;
  peak: StoryDay;
  second: StoryDay | null;
  numbers: ReadonlyMap<string, number>;
}) {
  const all = soFar.at(-1) ?? 0;
  const outlets = (count: number) => `${count} ${count === 1 ? 'outlet' : 'outlets'}`;
  return (
    <NewsCard title="How did it spread?" answer={<><Strong>{outlets(all)}</Strong> by {dayWords(days.at(-1)!.day)}, from {soFar[0] ?? 0} on the first day</>}>
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">Outlets that ran it</p>
      <LinesChart
        lines={[{ name: 'Outlets', slot: 0, points: [...soFar] }]}
        pins={days.flatMap((day, at) => (numbers.has(day.day) ? [{ name: 'Outlets', at, number: numbers.get(day.day)! }] : []))}
        days={[shortDayWords(days[0]!.day), shortDayWords(days.at(-1)!.day)]}
        format={String}
        label={`Different outlets so far: ${days.map((day, at) => `${dayWords(day.day)} ${soFar[at] ?? 0}`).join(', ')}.`}
      />
      <ul className="border-t border-line">
        {first ? <HeadlineRow number={numbers.get(first.day) ?? null} title={`First: ${first.outlet}`} href={newsPageHref(symbol, { day: first.day })} meta={`${first.when} in New York, the first Lyra read in these days`} /> : null}
        <HeadlineRow number={numbers.get(peak.day) ?? null} title={`Peak: ${storiesWords(peak.stories)}`} href={newsPageHref(symbol, { day: peak.day })} meta={`${dayWords(peak.day)}${peak.soFar ? ' so far' : ''}, ${outlets(peak.outlets)}`} />
        {second ? <HeadlineRow number={numbers.get(second.day) ?? null} title={`Second rise: ${storiesWords(second.stories)}`} href={newsPageHref(symbol, { day: second.day })} meta={`${dayWords(second.day)}${second.soFar ? ' so far' : ''}, ${outlets(second.outlets)}`} /> : null}
      </ul>
    </NewsCard>
  );
}

/** Three quarters of a circle: the loudest day is the whole of it, the latest full trading day the part that is filled. */
function PeakRing({ share }: { share: number }) {
  const round = 2 * Math.PI * 42;
  const track = round * 0.75;
  const shown = Math.max(0, Math.min(1, share)) * track;
  const arc = (length: number, className: string) => (
    <circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" strokeDasharray={`${length.toFixed(2)} ${(round - length).toFixed(2)}`} transform="rotate(135 50 50)" className={className} />
  );
  const words = formatPercent(share * 100, 0);
  return (
    <span role="img" aria-label={`${words} of its loudest day`} className="relative block h-[108px] w-[108px] shrink-0 min-[375px]:h-[128px] min-[375px]:w-[128px]">
      <svg aria-hidden viewBox="0 0 100 100" className="block h-full w-full">
        {arc(track, 'stroke-track')}
        {shown > 0 ? arc(shown, 'stroke-series-1') : null}
      </svg>
      <span aria-hidden className="absolute inset-0 grid content-center justify-items-center text-small leading-[1.2] text-ink-3">
        <b className="text-title text-ink">{words}</b>
        of peak
      </span>
    </span>
  );
}

const FADE_WORDS = { faded: 'Yes', fading: 'A little', steady: 'Not yet' } as const;

/** 8. Is it fading? The latest full trading day beside the loudest day. */
export function IsItFading({ peak, fade }: { peak: StoryDay; fade: Fade }) {
  if (fade.state === 'too-soon') {
    return (
      <NewsCard title="Is it fading?" answer={<Strong>Too soon to say</Strong>}>
        <p className="text-sub text-ink-2">{`No full trading day has passed since ${dayWords(peak.day)}, its loudest day.`}</p>
      </NewsCard>
    );
  }
  return (
    <NewsCard title="Is it fading?" answer={<><Strong>{`${FADE_WORDS[fade.state]}.`}</Strong>{` ${storiesWords(fade.latest.stories)} on ${dayWords(fade.latest.day)}, from ${peak.stories}`}</>}>
      <div className="flex items-center gap-[12px] min-[375px]:gap-[16px]">
        <PeakRing share={fade.share} />
        <dl className="grid min-w-0 flex-1 gap-[8px] text-sub text-ink-2">
          {[[`Peak, ${dayWords(peak.day)}`, peak.stories], [dayWords(fade.latest.day), fade.latest.stories]].map(([name, count]) => (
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
