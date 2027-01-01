import { describe, expect, it } from 'vitest';
import { saveThemeDay, type ThemeDayDb, type ThemeDayRow } from '@/lib/news/theme-days';
import type { StoryTag } from '@/lib/news/story-days';
import { likeSessions } from '@/lib/news/theme-share';

/** 02:50 UTC on Thursday 31 Dec: 9:50pm on Wednesday in New York, after the evening news read. */
const NOW = new Date('2026-12-31T02:50:00Z');
const DAY = '2026-12-30';
const EVENING = '2026-12-30T23:44:00Z';
const tag = (ticker: string, headline: string, over: Partial<StoryTag> = {}): StoryTag => ({ ticker, headline, source: 'Wire', published_at: `${DAY}T15:10:00Z`, ...over });

/** The table by its own rules: a whole count stands, and a part one gives way only to a fuller one. */
function store({ names = ['AAPL', 'MSFT'], reads = {}, tags = [], cut = false, kept = [] }: { names?: string[]; reads?: Record<string, string>; tags?: StoryTag[]; cut?: boolean; kept?: ThemeDayRow[] }) {
  const table = new Map(kept.map((row) => [row.session, row]));
  const asked: string[][] = [];
  const db: ThemeDayDb = {
    names: async () => ({ data: names.map((symbol) => ({ symbol })), error: null }),
    reads: async () => ({ data: names.map((ticker) => ({ ticker, computed_at: reads[ticker] ?? EVENING })), error: null }),
    tags: async (from, to) => {
      asked.push([from, to]);
      return { rows: tags.filter((row) => !row.published_at || (row.published_at >= from && row.published_at <= to)), complete: !cut };
    },
    save: async (row) => {
      const held = table.get(row.session);
      if (held && (held.complete || !(row.complete || row.unread.length < held.unread.length))) return { data: 0, error: null };
      table.set(row.session, row);
      return { data: 1, error: null };
    },
    kept: async (sessions) => ({ data: sessions.flatMap((session) => table.get(session) ?? []), error: null }),
  };
  return { db, table, asked };
}

const TWO = [tag('AAPL', 'New chips for the phone'), tag('MSFT', 'A robotics lab opens')];

describe("keeping a session's stories by theme", () => {
  it('counts to the close, and one story tagged to two companies once', async () => {
    const both = 'An AI deal between the two';
    const { db, table } = store({ tags: [...TWO, tag('AAPL', both), tag('MSFT', both),
      tag('AAPL', 'After the bell on quantum', { published_at: `${DAY}T21:00:01Z` }), tag('AAPL', 'The day before on quantum', { published_at: '2026-12-30T04:30:00Z' })] });
    expect(await saveThemeDay(db, NOW)).toEqual({ status: 'saved', session: DAY, complete: true, stories: 3, companies: 2, unread: [], written: 1, compared: 0, withheld: 'too-few-sessions' });
    const row = table.get(DAY)!;
    expect(row.minutes).toBe(960);
    expect(Object.keys(row.themes).sort()).toEqual(['ai', 'chips', 'robotics']);
    expect(row.themes.ai).toMatchObject({ weight: 1, stories: 1 });
  });

  it('counts a short day to its own close', async () => {
    const at = (time: string) => ({ published_at: `2026-12-24T${time}Z` });
    const { db, table } = store({ reads: { AAPL: '2026-12-24T23:44:00Z', MSFT: '2026-12-24T23:44:00Z' }, tags: [tag('AAPL', 'New chips', at('17:59:00')), tag('MSFT', 'A robotics lab', at('18:01:00'))] });
    expect(await saveThemeDay(db, new Date('2026-12-25T02:50:00Z'))).toMatchObject({ session: '2026-12-24', stories: 1 });
    expect(table.get('2026-12-24')!.minutes).toBe(780);
  });

  it('counts the finished session, not the new day, when it runs after midnight in New York', async () => {
    const { db } = store({ tags: TWO });
    expect(await saveThemeDay(db, new Date('2026-12-31T06:50:00Z'))).toMatchObject({ status: 'saved', session: DAY, stories: 2 });
  });

  it.each([['before the close', '2026-12-30T19:50:00Z'], ['too soon after it to have asked later', '2026-12-30T21:20:00Z']])('says a count is not whole when a company was last read %s, and fills it later', async (_, at) => {
    const first = store({ reads: { MSFT: at }, tags: [TWO[0]!] });
    expect(await saveThemeDay(first.db, NOW)).toMatchObject({ complete: false, unread: ['MSFT'], companies: 2, written: 1, withheld: 'read-cut-short' });
    const second = store({ tags: TWO, kept: [...first.table.values()] });
    expect(await saveThemeDay(second.db, NOW)).toMatchObject({ complete: true, unread: [], stories: 2, written: 1 });
    const third = store({ tags: [TWO[0]!], kept: [...second.table.values()] });
    expect(await saveThemeDay(third.db, NOW)).toMatchObject({ complete: true, stories: 2, written: 0 });
  });

  it('lets a second part count stand only when fewer companies are unread', async () => {
    const names = ['NVDA', 'AAPL', 'MSFT'];
    const old = '2026-12-28T23:44:00Z';
    const first = store({ names, reads: { NVDA: old, MSFT: old }, tags: [TWO[0]!] });
    expect(await saveThemeDay(first.db, NOW)).toMatchObject({ complete: false, unread: ['MSFT', 'NVDA'], stories: 1, written: 1 });
    const second = store({ names, reads: { NVDA: old }, tags: TWO, kept: [...first.table.values()] });
    expect(await saveThemeDay(second.db, NOW)).toMatchObject({ complete: false, unread: ['NVDA'], stories: 2, written: 1 });
    const third = store({ names, reads: { NVDA: old, MSFT: old }, tags: [TWO[0]!], kept: [...second.table.values()] });
    expect(await saveThemeDay(third.db, NOW)).toMatchObject({ unread: ['NVDA'], stories: 2, written: 0 });
  });

  it('takes GOOG as read when GOOGL was, and leaves ASX and departed companies out', async () => {
    const { db } = store({ names: ['GOOG', 'GOOGL', 'BHP.AX', 'VRNS'], reads: { GOOG: '2026-06-01T00:00:00Z', 'BHP.AX': '2026-06-01T00:00:00Z', VRNS: '2026-06-01T00:00:00Z' }, tags: [tag('GOOGL', 'New chips'), tag('BHP.AX', 'A copper mine')] });
    expect(await saveThemeDay(db, NOW)).toMatchObject({ complete: true, companies: 2, unread: [], stories: 1 });
  });

  it('is not whole when a story has no time or no headline', async () => {
    const { db } = store({ tags: [...TWO, tag('AAPL', '')] });
    expect(await saveThemeDay(db, NOW)).toMatchObject({ complete: false, stories: 2 });
  });

  it('compares with the 20 like sessions once they are kept', async () => {
    const kept = likeSessions(DAY).map((session): ThemeDayRow => ({ session, minutes: 960, complete: true, stories: 2, themes: { chips: { weight: 2, stories: 2, mostlyOne: null } }, companies: 2, unread: [] }));
    expect(await saveThemeDay(store({ tags: TWO, kept }).db, NOW)).toMatchObject({ compared: 20, withheld: null });
    expect(await saveThemeDay(store({ tags: TWO, kept: kept.slice(1) }).db, NOW)).toMatchObject({ compared: 19, withheld: 'too-few-sessions' });
  });

  it('saves nothing when the news was not read since the close, or the list came back cut', async () => {
    const old = '2026-12-30T19:50:00Z';
    const stale = store({ reads: { AAPL: old, MSFT: old }, tags: TWO });
    expect(await saveThemeDay(stale.db, NOW)).toEqual({ status: 'failed', reason: 'no-news-read' });
    const cut = store({ tags: TWO, cut: true });
    expect(await saveThemeDay(cut.db, NOW)).toEqual({ status: 'failed', reason: 'stories cut short' });
    expect([stale.table.size, cut.table.size]).toEqual([0, 0]);
  });

  it('reads no story before the table exists, and says a refused save failed', async () => {
    const { db, asked } = store({ tags: TWO });
    expect(await saveThemeDay({ ...db, kept: async () => ({ data: null, error: { code: 'PGRST205' } }) }, NOW)).toEqual({ status: 'not-applied' });
    expect(asked).toEqual([]);
    expect(await saveThemeDay({ ...db, save: async () => ({ data: null, error: { code: 'P0001' } }) }, NOW)).toEqual({ status: 'failed', reason: 'save P0001' });
  });
});
