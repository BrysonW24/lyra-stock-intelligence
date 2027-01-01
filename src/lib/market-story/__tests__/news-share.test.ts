/**
 * "What the news was about": the line at the top, the bars' scale, and which saved day is shown against which. Every count
 * here is made up.
 */
import { describe, expect, it } from 'vitest';
import { namesInWords, newsShareLine, newsShareScale, type NewsShareRow } from '@/lib/market-story/news-share';
import { readNewsShare } from '@/lib/market-story/server-news-share';
import { likeSessions } from '@/lib/news/theme-share';

const row = (theme: string, share: number, usual: number | null, over: Partial<NewsShareRow> = {}): NewsShareRow => ({ theme, label: theme, share, usual, stories: 5, mostlyOne: null, ...over });
const other = (share: number, usual: number | null) => row('Unclassified', share, usual, { unclassified: true });

describe('the line at the top', () => {
  it('names the theme furthest over its usual share, from 5 points', () => {
    expect(newsShareLine([row('AI', 31, 26), row('Chips', 30, 22), other(39, 52)])).toBe('Chips had more of the news than usual');
    expect(newsShareLine([row('AI', 31, 26), other(69, 74)])).toBe('AI had more of the news than usual');
  });

  it('says about the usual mix only when every row is within 5 points', () => {
    expect(newsShareLine([row('AI', 30, 26), other(70, 74)])).toBe('About the usual mix');
  });

  it('says nothing when the mix changed and no theme is over, and with no usual share', () => {
    expect(newsShareLine([row('AI', 16, 26), other(84, 74)])).toBeNull();
    expect(newsShareLine([row('AI', 30, null), other(70, null)])).toBeNull();
    expect(newsShareLine([])).toBeNull();
  });
});

it('ends every bar at the next round 10 above the largest figure, and never past 100', () => {
  expect(newsShareScale([row('AI', 34, 26), other(26, 32)])).toBe(40);
  expect(newsShareScale([row('AI', 12, 30)])).toBe(40);
  expect(newsShareScale([row('AI', 100, null)])).toBe(100);
});

it('names up to four companies, then three and how many more', () => {
  expect(namesInWords(['A'])).toBe('A');
  expect(namesInWords(['A', 'B'])).toBe('A and B');
  expect(namesInWords(['A', 'B', 'C', 'D'])).toBe('A, B, C and D');
  expect(namesInWords(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
});

describe('the saved days', () => {
  // Thursday 17 Dec 2026, 9am in Sydney is two hours after Wednesday's close.
  const NOW = new Date('2026-12-16T23:00:00Z');
  const WEDNESDAY = '2026-12-16';
  const TUESDAY = '2026-12-15';
  const theme = (weight: number, symbol: string | null = null) => ({ weight, stories: Math.ceil(weight), mostlyOne: symbol ? { symbol, stories: Math.ceil(weight) } : null });
  const day = (session: string, over: object = {}) => ({ session, minutes: 960, complete: true, stories: 10, themes: { ai: theme(3), unclassified: theme(7) }, unread: [] as string[], ...over });
  const asked: string[][] = [];
  const kept = (rows: unknown, error: { code?: string } | null = null) => ({ kept: async (sessions: string[]) => { asked.push(sessions); return { data: rows, error }; } });
  const nameOf = (symbol: string) => `${symbol} Ltd`;
  const read = (rows: unknown, error: { code?: string } | null = null) => readNewsShare(NOW, nameOf, kept(rows, error));

  it('gives each theme beside the average of the 20 sessions before', async () => {
    const today = day(WEDNESDAY, { themes: { ai: theme(6, 'ZZA'), unclassified: theme(4) } });
    const news = await read([today, ...likeSessions(WEDNESDAY).map((session) => day(session))]);
    expect(news).toEqual({
      day: WEDNESDAY, stories: 10, compared: 20,
      rows: [
        { theme: 'ai', label: 'AI', share: 60, usual: 30, stories: 6, mostlyOne: { name: 'ZZA Ltd', stories: 6 } },
        { theme: 'unclassified', label: 'Unclassified', share: 40, usual: 70, stories: 4, mostlyOne: null, unclassified: true },
      ],
    });
  });

  it('gives the session before, under its own day, until the new one is counted', async () => {
    const news = await read([day(TUESDAY), day('2026-12-14')]);
    expect(news).toMatchObject({ day: TUESDAY, compared: 1 });
    // All 20 sessions before either day were asked for, in one read.
    expect(asked.at(-1)).toEqual(expect.arrayContaining([WEDNESDAY, ...likeSessions(WEDNESDAY), ...likeSessions(TUESDAY)]));
  });

  it('does not pass an older day off as the last one', async () => {
    expect(await read([day('2026-12-11')])).toBeNull();
  });

  it('gives no usual share and names the companies when some news was not read', async () => {
    const news = await read([day(WEDNESDAY, { complete: false, unread: ['ZZB'] }), ...likeSessions(WEDNESDAY).map((session) => day(session))]);
    expect(news).toMatchObject({ part: { unread: ['ZZB Ltd'] }, rows: [{ usual: null }, { usual: null }] });
  });

  it('does not say "mostly one company" of a single story', async () => {
    const news = await read([day(WEDNESDAY, { stories: 1, themes: { ai: theme(1, 'ZZA') } })]);
    expect(news).toMatchObject({ rows: [{ stories: 1, mostlyOne: null }] });
  });

  it('keeps a day with no stories apart from a day not counted and a read that failed', async () => {
    expect(await read([day(WEDNESDAY, { stories: 0, themes: {} })])).toMatchObject({ stories: 0, rows: [] });
    expect(await read([])).toBeNull();
    expect(await read(null, { code: 'PGRST205' })).toBeNull();
    expect(await read(null, { code: '57014' })).toBe('unreadable');
    expect(await readNewsShare(NOW, nameOf, { kept: () => Promise.reject(new Error('down')) })).toBe('unreadable');
  });

  it('does not use a damaged day', async () => {
    expect(await read([{ ...day(WEDNESDAY), themes: 'x' }, day(TUESDAY)])).toMatchObject({ day: TUESDAY });
  });
});
