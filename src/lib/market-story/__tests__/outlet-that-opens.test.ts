/** /story names the outlet a headline's link opens, and still counts and keys it by the stored name. Made-up headlines. */
import { describe, expect, it } from 'vitest';
import { sourceWords } from '@/components/market-story/StoryCards';
import { composeStory } from '@/lib/market-story/compose';
import { newsOfDay } from '@/lib/market-story/day-news';
import { headlinesForStory, type NewsRow } from '@/lib/market-story/load';
import { sourceNames } from '@/lib/market-story/source-count';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';
import type { SupabaseLike } from '@/lib/subscribe-store';

const AT = '2026-12-10T05:00:00.000Z';
const ZONE = 'Australia/Sydney';
const row = (source_domain: string | null): NewsRow => ({ title: 'Wall Street slides as Treasury yields jump', source: 'Yahoo', source_domain, url: 'https://finnhub.io/api/news?id=a1f0', published_at: AT });
const fact = (host: string | null) => {
  const story = composeStory({
    now: new Date('2026-12-10T08:00:00Z'), timeZone: ZONE,
    snapshot: {
      capturedAt: '2026-12-10T07:30:00Z',
      source: 'live',
      regime: 'neutral',
      dowChangePct: 0,
      vixPrice: 15,
      oilChangePct: 0.5,
      yield10yChangePct: 0.2,
      goldChangePct: 0.1,
      sp500ChangePct: -2.1, nasdaqChangePct: -2.9, vixChangePct: 22,
    },
    signals: [], held: [], watched: [], catalysts: [], headlines: headlinesForStory([row(host)]), official: [], crossovers: [], previousCloseAt: null,
  });
  return story.beats.flatMap((beat) => beat.facts).find((each) => each.kind === 'headline')!;
};

describe('the outlet a story on /story opens at', () => {
  it('is named in the sentence and in the line under it', () => {
    const told = fact('tikr.com');
    expect(told.text).toContain('” - TIKR, by way of Yahoo, ');
    expect(sourceWords(told.source, told, ZONE)).toMatch(/^TIKR, by way of Yahoo · Published /);
  });

  it('changes neither the fact’s id nor the source it is counted by', () => {
    const [told, before] = [fact('tikr.com'), fact('finnhub.io')];
    expect(before.text).toContain('” - Yahoo, ');
    expect(told.id).toBe(before.id);
    expect([sourceNames(told), sourceNames(before)]).toEqual([['Yahoo'], ['Yahoo']]);
  });

  it('is read with the day’s stored headlines', async () => {
    const stored = { ...row('tikr.com'), id: 'a', headline: row(null).title };
    const rows = await newsOfDay(fakeSupabase({ news_items: [stored], ticker_news_map: [] }) as unknown as SupabaseLike, '2026-12-10T00:00:00Z', '2026-12-11T00:00:00Z', 200);
    expect(headlinesForStory(rows)).toEqual([{ headline: row(null).title, source: 'Yahoo', opensAt: 'TIKR', url: row(null).url, at: AT }]);
  });
});
