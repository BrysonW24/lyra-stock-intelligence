'use client';

import { useState } from 'react';
import { HeadlineRow, kitLabelClass, PlainRow } from '@/components/ScreenKit';
import { ChartKeys, type ChartKey } from '@/components/ScreenKitCharts';
import { TryAgain } from '@/components/TryAgain';
import { TalkBars } from '@/components/tickers/TalkBars';
import type { TalkStory } from '@/components/tickers/talk-stories';
import { shortDayWords, storiesWords, usualWords } from '@/lib/news/words';
import { DAYS_KEPT } from '@/lib/news/story-days';
import type { TalkBar } from '@/lib/news/talk';

/** A day a tap can pick: an unusual one, or the last one counted. */
export interface TalkPick {
  /** Its bar's place in the picture. */
  place: number;
  day: string;
  stories: number;
  usual: number | null;
  /** Its newest headlines. "gone": the day is counted, but its headlines are past the days Lyra keeps them. */
  /** One for a selected day. Zero means no verifiable window. */
  readDays: number;
  headlines: TalkStory[] | 'gone' | 'unread';
}

/** What the picture's marks mean, naming only what is drawn. */
export function TalkKeys({ bars, usual, week = false }: { bars: readonly TalkBar[]; usual: string | null; week?: boolean }) {
  const keys: ChartKey[] = [
    ...(bars.some((bar) => bar.loud) ? [{ name: week ? 'Week with an unusual day' : 'Unusual day', slot: 0 }] : []),
    ...(usual === null ? [] : [{ name: `Usual, ${usual}`, slot: 'index' as const }]),
    ...(bars.some((bar) => bar.stories === null) ? [{ name: 'Not read yet', slot: 'rest' as const }] : []),
  ];
  return <ChartKeys label="What the marks mean" keys={keys} />;
}

/** In the keys' place while there is no usual: how far along the count is. */
export const NoUsualYet = ({ said }: { said: string }) => <p className="text-small text-ink-3">{said}</p>;

/** A row of a story: its headline in room for two lines, so nothing under it moves when the day changes. */
export const StoryRow = ({ story }: { story: TalkStory }) => <HeadlineRow title={story.title} meta={[story.outlet, story.when, !story.external && 'Source link unavailable'].filter(Boolean).join(' · ')} href={story.href ?? undefined} external={story.external} />;

/** Said in the headlines' place, so a day with none is never an empty card. */
export function NoHeadlines({ why, days }: { why: 'gone' | 'unread' | 'outside' | 'none'; days: string }) {
  const [headline, ...lines] = {
    gone: [`The headlines from ${days} are no longer kept`, `Lyra keeps a headline for ${DAYS_KEPT} days.`, 'The count stays.'],
    unread: ['The headlines did not load', 'The counts are as Lyra last read them.'],
    outside: [`Headline coverage unavailable for ${days}`, 'The counts are shown separately.'],
    none: days ? [`No matching headlines for ${days}.`]
      : ['No recent headline dates available', 'The counts are shown separately.'],
  }[why];
  return (
    <li className="grid gap-[12px] border-b border-line py-[12px]">
      <div className="text-sub text-ink-2">
        <p className="font-semibold text-ink">{headline}</p>
        {lines.map((line) => <p key={line}>{line}</p>)}
      </div>
      {why === 'unread' ? <TryAgain /> : null}
    </li>
  );
}

/**
 * "In the news" on the stock page (mockups/news-coverage-v3.html, frames 1, 1b, 6a and 6e): the last day's count
 * against the name's usual, three months of stories a day, and three headlines. A tap on the bars picks an unusual
 * day, or the last one, and the first line and the headlines follow. The card is one height whichever day is picked.
 */
export function TalkCard({ symbol, bars, picks, usual, usualSaid, coverageHref, loudHref }: {
  symbol: string;
  bars: readonly TalkBar[];
  /** In the order of the bars; the last one is the last day counted, and is picked first. */
  picks: readonly TalkPick[];
  usual: number | null;
  /** The usual as a figure, or with none yet, the sentence that says when one shows. */
  usualSaid: string;
  coverageHref: string;
  loudHref: string;
}) {
  const [at, setAt] = useState(picks.length - 1);
  const pick = picks[at]!;
  const { headlines } = pick;
  const heard = [
    `Stories about ${symbol} a day over 3 months.`,
    `${picks.map((one) => `${storiesWords(one.stories)} on ${shortDayWords(one.day)}`).join(', ')}.`,
    ...(usual === null ? [] : [`Usually ${usualSaid}.`]),
  ].join(' ');
  return (
    <section aria-label="In the news" data-testid="talk-card" className="terminal-panel rounded-panel px-[16px]">
      <h2 className="pt-[12px] text-body font-[650] text-ink">In the news</h2>
      <p className="mt-[4px] text-body text-ink-2" data-talk-line>
        <b className="font-semibold text-ink">{storiesWords(pick.stories)} on {shortDayWords(pick.day)}</b>, {usualWords(pick.stories, pick.usual)}
      </p>
      <p className={`mt-[8px] ${kitLabelClass}`}>Stories a day, 3 months</p>
      <TalkBars bars={bars} stops={picks.map(({ place }) => place)} at={pick.place} onChoose={(place) => setAt(picks.findIndex((one) => one.place === place))} usual={usual} label={heard} />
      {usual === null ? <NoUsualYet said={usualSaid} /> : <TalkKeys bars={bars} usual={usualSaid} />}
      <ul className="mt-[4px]">
        <li>
          <ul aria-label={`Headlines, ${shortDayWords(pick.day)}`} data-talk-headlines className="min-h-[231px] border-b border-line [&_.line-clamp-2]:min-h-[2.6em]">
            {typeof headlines === 'string' ? <NoHeadlines why={headlines} days={shortDayWords(pick.day)} />
              : headlines.length === 0 ? <NoHeadlines why="none" days={pick.readDays === 0 ? '' : `the ${pick.readDays} ${pick.readDays === 1 ? 'day' : 'days'} read`} />
                : headlines.map((story) => <StoryRow key={`${story.title}|${story.outlet}`} story={story} />)}
          </ul>
        </li>
        <PlainRow tall name="All coverage" href={coverageHref} chevron />
        <PlainRow tall name="How loud it is, day by day" href={loudHref} chevron />
      </ul>
    </section>
  );
}
