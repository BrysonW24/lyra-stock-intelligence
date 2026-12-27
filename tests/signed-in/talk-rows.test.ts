import { describe, expect, it } from 'vitest';
import { groupShares, talkedAbout, type CountedDay } from '@/lib/news/talk';
// @ts-expect-error a plain Node module, run as it is by the picture job
import { TALK_NAME, talkRows } from './talk-rows.mjs';

type Rows = { company_story_days: Array<CountedDay & { symbol: string }>; ticker_news_map: Array<{ published_at: string }>; news_items: unknown[] };

/** The pictures show what the drawing shows only while the made-up counts hold it. */
describe('the made-up counts behind the news pictures', () => {
  const rows = talkRows(Date.parse('2026-12-27T09:00:00Z')) as Rows;
  const counts = new Map<string, CountedDay[]>();
  for (const row of rows.company_story_days) counts.set(row.symbol, [...(counts.get(row.symbol) ?? []), row]);
  const last = rows.company_story_days[0]!.day;

  it('has two names far above their usual on the last day, and the rest near theirs', () => {
    expect(last).toBe('2026-12-26');
    expect(talkedAbout(counts, last).map(({ symbol }) => symbol)).toEqual([TALK_NAME, 'AMD']);
  });

  it('holds as many headlines for the last day as it counts', () => {
    expect(rows.ticker_news_map.filter(({ published_at }) => published_at.startsWith(last))).toHaveLength(14);
    expect(rows.news_items).toHaveLength(rows.ticker_news_map.length);
  });

  it('covers enough of one theme to compare', () => {
    counts.delete('AMD');
    expect(groupShares(counts, '2026-09-28', last)!.all.rows).toHaveLength(8);
  });
});
