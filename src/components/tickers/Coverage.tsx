import { EmptyState, Notice, SourceLine } from '@/components/ScreenKit';
import { SKELETON } from '@/components/phone/Figure';
import { AgainstOthers } from '@/components/tickers/AgainstOthers';
import { AllCoverage } from '@/components/tickers/AllCoverage';
import { finished } from '@/components/tickers/how-it-is-doing';
import { closesOver, groupsFor, othersGroup } from '@/components/tickers/others-groups';
import { readDoing } from '@/components/tickers/read-doing';
import { talkStories } from '@/components/tickers/talk-stories';
import { newYorkTime } from '@/components/tickers/TickerNews';
import { tradingCurrency } from '@/lib/fx';
import { dayWords, NEWS_IS_A_COUNT, shortDayWords } from '@/lib/news/words';
import { readStoryTags } from '@/lib/news/read-story-days';
import { daysAsked, lastDrawn } from '@/lib/news/read-talk';
import { readDayCounts } from '@/lib/news/read-usual-days';
import { daysRead, LOUD_FROM, outletsOf, storiesRead } from '@/lib/news/story-days';
import { daysBefore, TALK_SPANS } from '@/lib/news/talk';
import { lastCounted, talkDays } from '@/lib/news/talk-days';
import { dayOfCounting, UNUSUAL_TIMES, USUAL_OVER_DAYS, usualBefore, usualFigure, usualProgress, type DayCounts } from '@/lib/news/usual-days';
import type { TickerSetting } from '@/types/scanner';

/** The most headlines one day sends to the page, and what the comparison with others covers. */
const MOST_A_DAY = 30;
const OTHERS_OVER = TALK_SPANS['3M'];

/** The page's shape while it loads: the first card's figure, switch, two pictures and rows, where they will be. */
export function CoverageLoading() {
  return (
    <div className="grid gap-[12px] lg:grid-cols-5 lg:items-start lg:gap-[16px]">
      <div className="terminal-panel grid gap-[12px] rounded-panel p-[16px] lg:col-span-3">
        <span aria-hidden className={`block h-[64px] w-1/2 ${SKELETON}`} />
        <span aria-hidden className={`block h-[44px] w-[140px] ${SKELETON}`} />
        <span aria-hidden className={`block h-[104px] lg:h-[150px] ${SKELETON}`} />
        <span aria-hidden className={`block h-[96px] lg:h-[130px] ${SKELETON}`} />
        {[0, 1, 2].map((row) => <span key={row} aria-hidden className={`block h-[52px] ${SKELETON}`} />)}
      </div>
      <div className="terminal-panel grid gap-[12px] rounded-panel p-[16px] lg:col-span-2">
        {[0, 1, 2].map((row) => <span key={row} aria-hidden className={`block h-[60px] ${SKELETON}`} />)}
      </div>
    </div>
  );
}

/**
 * All coverage of one company (mockups/news-coverage-v3.html, frames 2, 2a, 2b and 3): its stories a day under its
 * price, the headlines Lyra still holds, who runs them, and its share beside other names. The counts go back a year; a
 * headline and the outlet that ran it are kept for 10 days, so the last two say which days they cover.
 */
export async function Coverage({ symbol, tickers, now = new Date() }: { symbol: string; tickers: readonly TickerSetting[]; now?: Date }) {
  if (tradingCurrency(symbol) !== 'USD') {
    return (
      <>
        <Notice headline={`Lyra does not count stories about ${symbol}`} lines={['Its news source covers US companies only.']} />
        <SourceLine />
      </>
    );
  }
  const groups = groupsFor(symbol, tickers);
  const [counts, others, read, doing] = await Promise.all([
    readDayCounts([symbol], daysAsked(TALK_SPANS['1Y'] + USUAL_OVER_DAYS), now),
    readDayCounts(groups.flatMap((group) => group.symbols), daysAsked(OTHERS_OVER), now),
    readStoryTags(symbol),
    readDoing(symbol).catch(() => null),
  ]);
  const saved: DayCounts = (counts.status === 'read' ? counts.counts.get(symbol) : null) ?? new Map();
  const last = lastCounted(saved);
  const end = last ? lastDrawn(last, now) : null;
  const days = end ? talkDays(saved, daysBefore(end, TALK_SPANS['1Y'] - 1), end) : [];
  const usual = last ? usualBefore(last, saved) : null;
  const closes = doing && days.length > 0 ? closesOver(days.map(({ day }) => day), finished(doing.own)) : null;
  const lastClose = doing ? finished(doing.own).dates.at(-1) : undefined;

  const held = read?.status === 'read' ? daysRead(read.readAt, now) : [];
  const stories = read?.status === 'read' ? storiesRead(read.tags, held) : [];
  const seen = new Map<string, number>();
  const sent = stories.filter(({ day }) => {
    seen.set(day, (seen.get(day) ?? 0) + 1);
    return seen.get(day)! <= MOST_A_DAY;
  });
  const beside = last && others.status === 'read' ? groups.flatMap((group) => othersGroup(symbol, group, others.counts, daysBefore(last, OTHERS_OVER - 1), last) ?? []) : [];

  if (days.length === 0 && stories.length === 0 && read?.status === 'never' && counts.status !== 'unread') {
    return (
      <>
        <div className="terminal-panel rounded-panel"><EmptyState line={`News coverage for ${symbol} is unavailable`} second="Lyra has no record of a completed news read for this company." /></div>
        <SourceLine />
      </>
    );
  }
  return (
    <>
      {counts.status === 'unread' ? <Notice kind="caution" headline="The counts did not load" lines={['The headlines are as Lyra last read them.']} />
        : days.length === 0 ? <Notice headline={`Stories about ${symbol} are not counted by day yet`} lines={['Its headlines are below.']} /> : null}
      <AllCoverage
        symbol={symbol} days={days} closes={closes?.some((close) => close !== null) ? closes : null}
        stories={await talkStories(symbol, sent)} storiesTotal={stories.length} firstHeld={held[0] ?? null} lastHeld={held.at(-1) ?? null} linked={read?.status === 'read' || read?.status === 'never'}
        outlets={outletsOf(stories)} heldDays={held.length > 0 ? `${shortDayWords(held[0]!)} to ${shortDayWords(held.at(-1)!)}` : ''}
        usualSaid={usual === null ? usualProgress(last ? dayOfCounting(last, saved) : null) : usualFigure(usual)}
        others={beside.length > 0 ? <AgainstOthers symbol={symbol} groups={beside} /> : null}
      />
      <SourceLine lines={[
        ...(read?.status === 'read' ? [{ text: `Stories: Finnhub, read ${newYorkTime(read.readAt)} New York` }] : []),
        ...(last ? [{ text: `Unusual: ${LOUD_FROM} or more, and ${UNUSUAL_TIMES} times its usual` }] : []),
        ...(lastClose && days.length > 0 ? [{ text: `Prices: Yahoo Finance, close ${dayWords(lastClose)}` }] : []),
        { text: NEWS_IS_A_COUNT },
      ]} />
    </>
  );
}
