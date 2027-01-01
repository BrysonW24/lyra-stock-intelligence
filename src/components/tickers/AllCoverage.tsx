'use client';

import { Sentences } from '@/components/Sentences';
import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { HeadlineFigure, ICON, kitLabelClass } from '@/components/ScreenKit';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { NoHeadlines, NoUsualYet, StoryRow, TalkKeys } from '@/components/tickers/TalkCard';
import { barDays, PriceOverBars, TalkBars } from '@/components/tickers/TalkBars';
import type { TalkStory } from '@/components/tickers/talk-stories';
import { dayWords, shortDayWords, storiesWords } from '@/lib/news/words';
import type { Outlet } from '@/lib/news/story-days';
import { dayBars, TALK_SPANS, weekBars, type TalkBar, type TalkDay, type TalkSpan } from '@/lib/news/talk';
import { oneOf, onOrOff, useKeptChoice } from '@/components/use-kept-choice';

const CARD = 'terminal-panel min-w-0 rounded-panel px-[16px]';
const TITLE = 'pt-[12px] text-body font-[650] text-ink';
const LABEL: Record<TalkSpan, string> = { '1M': '1 month', '3M': '3 months', '1Y': '1 year' };
/** The headlines shown before "All", the unusual days shown before "All", and the outlets named. */
const FEW = 3;
const DAYS_LISTED = 5;
const OUTLETS_NAMED = 5;
const keptSpan = oneOf(Object.keys(TALK_SPANS) as TalkSpan[]);

/** The last row of a list that has more: a press shows the rest in place. */
function MoreRow({ name, second, onPress }: { name: string; second?: string; onPress: () => void }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" onClick={onPress} className="flex min-h-[52px] w-full items-center justify-between gap-[12px] py-[8px] text-left transition hover:bg-panel">
        <span className="min-w-0">
          <span className="block text-body font-semibold text-ink">{name}</span>
          {second ? <span className="block text-xs text-ink-3">{second}</span> : null}
        </span>
        <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </button>
    </li>
  );
}

/** One day, or one week, as a row that opens in place: its count, then its headlines. */
function DayRow({ bar, stories, emptyReason, open, onPress }: { bar: TalkBar; stories: readonly TalkStory[]; emptyReason: Parameters<typeof NoHeadlines>[0]['why']; open: boolean; onPress: () => void }) {
  const [all, setAll] = useState(false);
  const own = stories.filter(({ day }) => day >= bar.from && day <= bar.to);
  const count = bar.stories;
  if (count === null) return null;
  const shown = all ? own : own.slice(0, FEW);
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" aria-expanded={open} onClick={onPress} className="flex min-h-[52px] w-full items-center justify-between gap-[12px] py-[8px] text-left transition hover:bg-panel">
        <span className="min-w-0">
          <span className="block text-body font-semibold text-ink">{bar.from === bar.to ? dayWords(bar.from) : barDays(bar)}</span>
          <span className="block text-xs text-ink-3">{storiesWords(count)}{open && own.length > 0 ? ', New York time' : ''}</span>
        </span>
        <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && count > 0 ? (
        <ul aria-label={`Headlines, ${barDays(bar)}`} className="[&>li:last-child]:border-b-0">
          {shown.map((story) => <StoryRow key={`${story.title}|${story.outlet}`} story={story} />)}
          {own.length > shown.length ? <MoreRow name={`All ${own.length} from ${bar.from === bar.to ? 'this day' : 'this week'}`} onPress={() => setAll(true)} /> : null}
          {own.length === 0 ? <NoHeadlines why={emptyReason} days={barDays(bar)} /> : null}
          {all && own.length < count ? <li className="py-[8px] text-small text-ink-3">{`The newest ${own.length} of ${count}.`}</li> : null}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * The picture that leads All coverage (news-coverage-v3.html, frames 2 and 2a): the price over the stories on the same
 * dates, one switch for both, then the unusual days. Any day can be picked: it opens at the top of the list if it is not
 * one of them already.
 */
function OverTime({ symbol, days, closes, stories, firstHeld, lastHeld, linked, usualSaid }: { symbol: string; days: readonly TalkDay[]; closes: ReadonlyArray<number | null> | null; stories: readonly TalkStory[]; firstHeld: string | null; lastHeld: string | null; linked: boolean; usualSaid: string }) {
  // Kept with the page's place in history, so Back from a story finds the time shown, the day picked and the list as
  // they were left. A kept day counts only while it is one of the days counted here.
  const [span, setSpan] = useKeptChoice<TalkSpan>('coverage.span', '3M', keptSpan);
  const [picked, setPicked] = useKeptChoice<string | null>('coverage.day', null, (kept) => (kept === null ? null : days.find(({ day }) => day === kept)?.day));
  const [every, setEvery] = useKeptChoice('coverage.every', false, onOrOff);
  const week = span === '1Y';
  const from = days.length - TALK_SPANS[span];
  const shown = days.slice(from);
  const bars = week ? weekBars(shown) : dayBars(shown);
  const priceOf = new Map(days.map(({ day }, place) => [day, closes?.[place] ?? null]));
  const counted = shown.filter(({ stories: count }) => count !== null);
  const total = counted.reduce((sum, { stories: count }) => sum + (count ?? 0), 0);
  const usual = [...days].reverse().find(({ stories: count }) => count !== null)?.usual ?? null;
  const stops = bars.flatMap((bar, place) => (bar.stories === null ? [] : [place]));
  const at = picked === null ? null : bars.findIndex((bar) => bar.from === picked);
  const loud = bars.filter((bar) => bar.loud && bar.stories !== null).reverse();
  const pickedBar = at === null || at < 0 ? null : bars[at]!;
  const top = pickedBar && !pickedBar.loud ? [pickedBar] : [];
  // The picked day is always in the list, even past the few it starts with.
  const listed = loud.filter((bar, place) => every || place < DAYS_LISTED || bar === pickedBar);
  const dates = `${shortDayWords(shown[0]!.day)} to ${shortDayWords(shown.at(-1)!.day)}`;
  const anyRead = counted.length > 0;
  const coverage = anyRead ? storiesWords(total) : 'Coverage unavailable';
  const heard = [
    `Stories about ${symbol} ${week ? 'a week' : 'a day'}, ${dates}: ${coverage}.`,
    ...(loud.length > 0 ? [`Unusual: ${loud.map((bar) => `${barDays(bar)} ${bar.stories}`).join(', ')}.`]
      : anyRead ? ['No unusual day among the days read.'] : []),
    ...(week || usual === null ? [] : [`Usually ${usualSaid} a day.`]),
  ].join(' ');
  const emptyReason = (bar: TalkBar) => {
    if (!linked) return 'unread';
    if (firstHeld && bar.to < firstHeld) return 'gone';
    if (firstHeld && lastHeld && bar.from >= firstHeld && bar.to <= lastHeld) return 'none';
    return 'outside';
  };
  const change = (next: TalkSpan) => {
    setSpan(next);
    setPicked(null);
    setEvery(false);
  };
  return (
    <section aria-label="Stories over time" data-testid="talk-over-time" className={CARD}>
      <div className="pt-[16px]">
        <HeadlineFigure label={`In ${LABEL[span]}`} value={coverage} note={counted.length === shown.length ? dates : `${dates}, ${counted.length} of ${shown.length} days read`} />
      </div>
      <div className="mt-[8px]"><SpanSwitch label="Time shown" value={span} onChange={change} options={(Object.keys(TALK_SPANS) as TalkSpan[]).map((value) => ({ value, label: value }))} /></div>
      <h3 className={`mt-[8px] ${kitLabelClass}`}>Price, US$</h3>
      {closes ? <PriceOverBars bars={bars} closes={bars.map((bar) => priceOf.get(bar.to) ?? null)} label={`${symbol}'s closing price on the same dates, with a dot on each unusual day`} /> : (
        <div className="py-[12px] text-sub text-ink-2">
          <p>The prices did not load.</p>
          <p>The counts are as Lyra last read them.</p>
        </div>
      )}
      <h3 className={kitLabelClass}>{week ? 'Stories a week' : 'Stories a day'}</h3>
      <TalkBars tall whole bars={bars} stops={stops} at={at !== null && at >= 0 ? at : null} onChoose={(place) => setPicked(bars[place]!.from)} usual={week ? null : usual} label={heard} />
      {usual === null ? <NoUsualYet said={usualSaid} /> : <TalkKeys bars={bars} usual={week ? null : usualSaid} week={week} />}
      <h3 className={TITLE}>{week ? 'Weeks with an unusual day' : 'Unusual days'}</h3>
      <ul>
        {[...top, ...listed].map((bar) => (
          <DayRow key={bar.from} bar={bar} stories={stories} emptyReason={emptyReason(bar)} open={bar.from === picked} onPress={() => setPicked(bar.from === picked ? null : bar.from)} />
        ))}
        {loud.length > listed.length ? <MoreRow name={`All ${loud.length} ${week ? 'weeks' : 'unusual days'}`} onPress={() => setEvery(true)} /> : null}
        {loud.length === 0 ? <li className="py-[12px] text-sub text-ink-2">{!anyRead ? 'No days in this period were read.' : usual === null ? 'None can be marked until there is a usual.' : 'None on the days read.'}</li> : null}
      </ul>
    </section>
  );
}

/** "Stories, newest first" (frame 2b): every headline Lyra still holds. */
function Stories({ stories, total, linked, days }: { stories: readonly TalkStory[]; total: number; linked: boolean; days: string }) {
  const [all, setAll] = useKeptChoice('coverage.stories', false, onOrOff);
  const shown = all ? stories : stories.slice(0, FEW);
  return (
    <section aria-label="Stories, newest first" data-testid="talk-stories" className={CARD}>
      <h2 className={TITLE}>Stories, newest first</h2>
      <ul>
        {stories.length === 0 ? <NoHeadlines why={linked ? 'none' : 'unread'} days={days} /> : shown.map((story) => <StoryRow key={`${story.title}|${story.outlet}`} story={story} />)}
        {stories.length > shown.length ? <MoreRow name={`All ${storiesWords(total)}`} second={days} onPress={() => setAll(true)} /> : null}
      </ul>
      {all && stories.length < total ? <p className="py-[8px] text-small text-ink-3">{`The newest ${stories.length} of ${total}.`}</p> : null}
    </section>
  );
}

/** "Who is talking about it" (frame 2b): the outlets with the most stories, then how many more there are. */
function Outlets({ outlets, days }: { outlets: readonly Outlet[]; days: string }) {
  const [all, setAll] = useKeptChoice('coverage.outlets', false, onOrOff);
  if (outlets.length === 0) return null;
  const most = outlets[0]!.stories;
  const shown = all ? outlets : outlets.slice(0, OUTLETS_NAMED);
  const rest = outlets.slice(shown.length);
  return (
    <section aria-label="Who is talking about it" data-testid="talk-outlets" className={CARD}>
      <h2 className={TITLE}>Who is talking about it</h2>
      <p className="text-xs text-ink-3"><Sentences plain headline={`Stories from ${days}.`} lines={['Grouped by feed source.']} /></p>
      <ul className="grid gap-[12px] py-[12px]">
        {shown.map(({ name, stories }) => (
          <li key={name}>
            <span className="flex items-baseline justify-between gap-[12px] text-sub text-ink-2">
              <span className="min-w-0 break-words">{name}</span>
              <b className="shrink-0 font-semibold tabular-nums text-ink">{stories}</b>
            </span>
            <span aria-hidden className="mt-[4px] block h-[8px] overflow-hidden rounded-full bg-track"><span className="block h-full rounded-full bg-series-1" style={{ width: `${(stories / most) * 100}%` }} /></span>
          </li>
        ))}
      </ul>
      {rest.length > 0 ? (
        <ul className="border-t border-line">
          <MoreRow name={`${rest.length} more ${rest.length === 1 ? 'outlet' : 'outlets'}`} second={`${storiesWords(rest.reduce((sum, { stories }) => sum + stories, 0))}${rest.length === 1 ? '' : ' between them'}`} onPress={() => setAll(true)} />
        </ul>
      ) : null}
    </section>
  );
}

/**
 * All coverage of one company. On a phone the order is the picture, the stories, who runs them, then against others; on
 * a laptop the outlets and the stories stand beside the other two, as drawn.
 */
export function AllCoverage({ symbol, days, closes, stories, storiesTotal, firstHeld, lastHeld, linked, outlets, heldDays, usualSaid, others }: {
  symbol: string;
  /** A year of days, oldest first; empty for a name that is not counted, which has its headlines alone. */
  days: readonly TalkDay[];
  /** One close a day, on the same days. Null when the prices did not load. */
  closes: ReadonlyArray<number | null> | null;
  /** The headlines Lyra still holds, newest first, and how many there are. */
  stories: readonly TalkStory[];
  storiesTotal: number;
  /** The first day whose headlines are still held. */
  firstHeld: string | null;
  lastHeld: string | null;
  /** False when the headlines did not load. */
  linked: boolean;
  outlets: readonly Outlet[];
  /** The days those headlines are from: "16 Dec to 23 Dec". */
  heldDays: string;
  /** The usual as a figure, or with none yet, the sentence that says when one shows. */
  usualSaid: string;
  others: ReactNode;
}) {
  if (days.length === 0) {
    return (
      <>
        <Stories stories={stories} total={storiesTotal} linked={linked} days={heldDays} />
        <Outlets outlets={outlets} days={heldDays} />
      </>
    );
  }
  return (
    <div className="grid gap-[12px] lg:grid-cols-5 lg:items-start lg:gap-[16px]">
      <div className="min-w-0 lg:col-span-3 lg:row-start-1"><OverTime symbol={symbol} days={days} closes={closes} stories={stories} firstHeld={firstHeld} lastHeld={lastHeld} linked={linked} usualSaid={usualSaid} /></div>
      <div className="grid min-w-0 gap-[12px] lg:col-span-2 lg:col-start-4 lg:row-span-2 lg:row-start-1 lg:gap-[16px]">
        <div className="min-w-0 lg:order-2"><Stories stories={stories} total={storiesTotal} linked={linked} days={heldDays} /></div>
        <div className="min-w-0 empty:hidden lg:order-1"><Outlets outlets={outlets} days={heldDays} /></div>
      </div>
      {others ? <div className="min-w-0 lg:col-span-3 lg:row-start-2">{others}</div> : null}
    </div>
  );
}
