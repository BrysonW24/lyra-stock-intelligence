// @vitest-environment jsdom
/**
 * One company in the news (mockups/holding-bad-press-v4-pictures.html). The drawing's rules are what is tested: a
 * count and never good or bad, no cause, a day that was not read never drawn as a short bar, and nothing claimed that
 * Lyra does not hold.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InTheNews } from '@/components/tickers/InTheNews';
import { OPEN_LAUNCHER_EVENT } from '@/lib/launcher-events';
import { isQuiet, nextDay } from '@/lib/news/story-days';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

const held = vi.hoisted(() => ({ client: null as unknown, saved: null as unknown, doing: vi.fn(), results: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.client, createSupabaseServiceClient: () => held.saved }));
vi.mock('@/components/tickers/read-doing', () => ({ readDoing: held.doing }));
vi.mock('@/components/tickers/next-results', async (own) => ({ ...(await own<typeof import('@/components/tickers/next-results')>()), readNextResults: held.results }));

/** 9:40am on Wed 23 Dec 2026 in New York, and an hour later. */
const READ = '2026-12-23T14:40:00.000Z';
const NOW = new Date('2026-12-23T15:40:00Z');
/** Stories a day, and who ran them. The 17th is the loudest, the 22nd rises again, the 23rd is not over. */
const WEEK: Array<[string, Record<string, number>]> = [
  ['2026-12-16', { Ward: 1 }], ['2026-12-17', { Ward: 6, Lantern: 5, Beacon: 4, Harbour: 3, Device: 2 }], ['2026-12-18', { Lantern: 4 }],
  ['2026-12-21', { Beacon: 3 }], ['2026-12-22', { Lantern: 6, Kestrel: 5 }], ['2026-12-23', { Ward: 2 }],
];
const rowsOf = (week: typeof WEEK, symbol = 'NVDA') => {
  const tags = week.flatMap(([day, outlets]) => Object.entries(outlets).flatMap(([source, count]) =>
    Array.from({ length: count }, (_, n) => ({ ticker: symbol, headline: `${source} ${day} item ${n}`, source, published_at: `${day}T13:${String(n).padStart(2, '0')}:00.000Z` }))));
  return {
    ticker_news_map: tags,
    news_items: tags.map(({ headline, source, published_at }, id) => ({ id, headline, source, published_at, url: `https://${source.toLowerCase()}.test/${id}` })),
    hype_scores: [{ ticker: symbol, recent_count: tags.length, computed_at: READ }],
  };
};
const DATES = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22'];
const doing = (closes: number[]) => ({ dates: DATES, closes, lastDayFinished: true });

const RISK = { fact: 'It fell 21% from 3 Mar to 8 Apr', from: "By Yahoo's closes, from US$140.00 to US$110.60" };
const page = async (props: Partial<ComponentProps<typeof InTheNews>> = {}) =>
  render(await InTheNews({ symbol: 'NVDA', pick: null, mine: null, risks: [RISK], ask: null, now: NOW, ...props }));
const card = (name: string) => screen.getByRole('region', { name });

beforeEach(() => {
  held.client = fakeSupabase(rowsOf(WEEK));
  held.saved = null;
  held.doing.mockResolvedValue({ own: doing([100, 100, 90, 92, 93, 94]), indexName: 'S&P 500', market: doing([50, 50, 50.5, 50, 50, 50.5]), views: [] });
  held.results.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('one company in the news', () => {
  it('draws a bar for each day read, says the loudest, and marks the day that is not over', async () => {
    await page();
    const loud = card('How loud is it?');
    expect(loud.textContent).toContain('20 stories on Thu 17 Dec, the most of these 8 days');
    expect(within(loud).getByRole('img').getAttribute('aria-label')).toBe(
      'Stories about NVDA a day: Wed 16 Dec 1, Thu 17 Dec 20, Fri 18 Dec 4, Sat 19 Dec 0, Sun 20 Dec 0, Mon 21 Dec 3, Tue 22 Dec 11, Wed 23 Dec 2 so far.',
    );
    expect(loud.querySelectorAll('[data-tone="quiet"]')).toHaveLength(1);
    expect(loud.textContent).toContain('So far that day');
    // Lyra has no usual to set it beside, so it never calls the count high.
    expect(loud.textContent).toContain('no usual day for NVDA yet');
  });

  it('lets every day with a story be picked, by name, and no day without one', async () => {
    await page();
    const picks = within(within(card('How loud is it?')).getByRole('list', { name: 'Pick a day' })).getAllByRole('link');
    expect(picks.map((pick) => pick.getAttribute('aria-label'))).toEqual(['Wed 16 Dec: 1 story', 'Thu 17 Dec: 20 stories', 'Fri 18 Dec: 4 stories', 'Mon 21 Dec: 3 stories', 'Tue 22 Dec: 11 stories', 'Wed 23 Dec: 2 stories so far']);
    expect(picks[1]!.getAttribute('href')).toBe('/tickers/NVDA/news?day=2026-12-17#stories');
  });

  it('counts a headline two outlets ran once in its bar, and says why its list is longer', async () => {
    const rows = rowsOf(WEEK);
    const copy = { ...rows.ticker_news_map[0]!, headline: 'Nvidia opens a second plant in Arizona', published_at: '2026-12-18T15:00:00.000Z' };
    const both = [{ ...copy, source: 'Ward' }, { ...copy, source: 'Beacon' }];
    held.client = fakeSupabase({ ...rows, ticker_news_map: [...rows.ticker_news_map, ...both] });
    await page({ pick: { day: '2026-12-18' } });
    expect(card('How loud is it?').textContent).toContain('20 stories on Thu 17 Dec');
    expect(within(card('How loud is it?')).getByRole('link', { name: 'Fri 18 Dec: 5 stories' })).toBeTruthy();
    expect(card('What are they saying?').textContent).toContain("Fri 18 Dec: 5 stories, 6 with other outlets' copies, newest first");
  });

  it('sets the price beside its index over the same days and says that is no proof', async () => {
    await page();
    const price = card('Did the price care?');
    expect(price.textContent).toContain('NVDA -6.0% to Tue 22 Dec, from the close before these days');
    expect(within(price).getByRole('list', { name: 'Lines in the chart' }).textContent).toBe('NVDA-6.0%S&P 500+1.0%');
    expect(price.textContent).toContain('That does not show one caused the other.');
  });

  it("marks a picked day on the price, gives that day's own move, and lists only its stories", async () => {
    await page({ pick: { day: '2026-12-17' } });
    const price = card('Did the price care?');
    // At the middle of the picked day's own bar: the second of eight.
    expect(price.querySelector<HTMLElement>('[data-picked-day]')?.style.left).toBe('18.75%');
    expect(price.textContent).toContain('Thu 17 Dec: NVDA -10.0%, S&P 500 +1.0%.');
    const stories = card('What are they saying?');
    expect(stories.textContent).toContain('Thu 17 Dec: 20 stories, newest first');
    expect(within(stories).getAllByRole('link').filter((link) => link.getAttribute('target') === '_blank')).toHaveLength(20);
    expect(within(stories).getByRole('link', { name: 'Back to the newest 5' }).getAttribute('href')).toBe('/tickers/NVDA/news#stories');
  });

  it('names who ran the most, and opens one outlet or all of them', async () => {
    await page();
    const who = card('Who is saying it?');
    expect(who.textContent).toContain('41 stories from 6 outlets');
    const links = within(who).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      ['Lantern15', '/tickers/NVDA/news?outlet=Lantern#stories'], ['Ward9', '/tickers/NVDA/news?outlet=Ward#stories'], ['Beacon7', '/tickers/NVDA/news?outlet=Beacon#stories'],
      ['Kestrel5', '/tickers/NVDA/news?outlet=Kestrel#stories'], ['Harbour3', '/tickers/NVDA/news?outlet=Harbour#stories'], ['1 more outlet2', '/tickers/NVDA/news?all=1#stories'],
    ]);
    cleanup();
    await page({ pick: { outlet: 'Kestrel' } });
    expect(card('What are they saying?').textContent).toContain('Kestrel: 5 stories, newest first');
  });

  it('follows the outlets as they joined, with the same number for a day in both pictures', async () => {
    await page();
    const spread = card('How did it spread?');
    expect(spread.textContent).toContain('6 outlets by Wed 23 Dec, from 1 on the first day');
    expect(within(spread).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Dot 1 on the chart. 1First: Ward16 Dec, 8:00am in New York, the first Lyra read in these days',
      'Dot 2 on the chart. 2Peak: 20 storiesThu 17 Dec, 5 outlets',
      'Dot 3 on the chart. 3Second rise: 11 storiesTue 22 Dec, 2 outlets',
    ]);
    expect(within(spread).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['16', '17', '22'].map((date) => `/tickers/NVDA/news?day=2026-12-${date}#stories`));
    const dots = [...card('How loud is it?').querySelectorAll('[data-number-dot]')].map((dot) => dot.textContent);
    expect(dots).toEqual(['1', '2', '3']);
    // The price line carries the same numbers on the same days, and says them.
    const price = card('Did the price care?');
    expect([...price.querySelectorAll<HTMLElement>('[data-pin]')].map((pin) => [pin.textContent, pin.style.left])).toEqual([['1', '6.3%'], ['2', '18.8%'], ['3', '81.3%']]);
    expect(within(price).getByRole('img').getAttribute('aria-label')).toMatch(/, with 1 on Wed 16 Dec, 2 on Thu 17 Dec, 3 on Tue 22 Dec\.$/);
  });

  it('measures fading on the last full trading day', async () => {
    await page();
    const fading = card('Is it fading?');
    expect(fading.textContent).toContain('A little. 11 stories on Tue 22 Dec, from 20');
    expect(within(fading).getByRole('img').getAttribute('aria-label')).toBe('55% of its loudest day');
  });

  it('draws no rise, spread or fading for a week with too few stories to call one', async () => {
    held.client = fakeSupabase(rowsOf([['2026-12-17', { Ward: 2 }], ['2026-12-21', { Beacon: 1 }]]));
    await page();
    expect(card('How loud is it?').textContent).toContain('3 stories in these 8 days');
    expect(card('How loud is it?').querySelector('[data-number-dot]')).toBeNull();
    expect(screen.queryByRole('region', { name: 'How did it spread?' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Is it fading?' })).toBeNull();
    expect(card('Who is saying it?').textContent).toContain('3 stories from 2 outlets');
  });

  it('lists the newest five with their outlet and time, each opening at the outlet, then all of them', async () => {
    await page();
    const stories = card('What are they saying?');
    const links = within(stories).getAllByRole('link');
    expect(links).toHaveLength(6);
    expect(links[0]!.textContent).toBe('Ward 2026-12-23 item 1Ward · 23 Dec, 8:01am');
    expect(links[0]!.getAttribute('href')).toMatch(/^https:\/\/ward\.test\//);
    expect([links[5]!.textContent, links[5]!.getAttribute('href')]).toEqual(['All 41 stories', '/tickers/NVDA/news?all=1#stories']);
  });

  it('takes a day or an outlet that is not on the page for no pick', async () => {
    await page({ pick: { day: '2026-12-01' } });
    expect(card('What are they saying?').textContent).toContain('Newest first');
    cleanup();
    await page({ pick: { outlet: 'Nobody' } });
    expect(within(card('What are they saying?')).getAllByRole('link')).toHaveLength(6);
  });

  it('never says good, bad, positive or negative, or that the stories moved the price', async () => {
    const { container } = await page({ pick: { day: '2026-12-17' }, mine: { pct: 6.2, of: null } });
    expect(container.textContent).not.toMatch(/\b(positive|negative|bad press|sentiment|because of|led to|drove)\b/i);
    expect(container.textContent).toContain('A count, not good or bad news');
  });
});

describe('what it means for the reader', () => {
  it('gives the share they hold, what could go wrong and the next results, with whose estimate it is', async () => {
    held.results.mockResolvedValue({ results_date: '2027-02-04', is_estimate: true, read_at: '2026-12-22T20:00:00Z' });
    await page({ mine: { pct: 6.2, of: null } });
    const me = card('What does it mean for me?');
    expect(me.textContent).toContain('6.2% of your portfolio');
    expect(within(me).getByRole('img').getAttribute('aria-label')).toBe('NVDA is 6.2% of your portfolio');
    expect(me.textContent).toContain(RISK.fact);
    expect(me.textContent).toContain('Next resultsAbout 4 Feb');
    expect(me.textContent).toContain("Yahoo's estimate");
  });

  it('says a share within one currency is that, and a share it cannot work out is that', async () => {
    await page({ mine: { pct: 62, of: 'USD' } });
    expect(card('What does it mean for me?').textContent).toContain('62.0% of your USD holdings');
    cleanup();
    await page({ mine: 'unknown' });
    expect(card('What does it mean for me?').textContent).toContain('cannot be worked out just now');
    cleanup();
    await page({ mine: 'none' });
    expect(card('What does it mean for me?').textContent).toContain('You do not hold NVDA.');
    cleanup();
    // A reader with no account is told nothing about what they hold.
    await page();
    expect(card('What does it mean for me?').textContent).not.toMatch(/hold|your portfolio/);
  });

  it('opens the price level form with the name handed over, and asks its one question, neither in an address', async () => {
    const asked = vi.fn();
    window.addEventListener(OPEN_LAUNCHER_EVENT, (event) => asked((event as CustomEvent).detail));
    await page({ ask: { card: 'In the news', question: 'What is happening with NVDA?', about: 'NVDA' } });
    expect(screen.getByRole('link', { name: 'Watch' }).getAttribute('href')).toBe('/watchlist#watch-rule');
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(asked).toHaveBeenCalledWith({ slot: 'chat', ask: { card: 'In the news', question: 'What is happening with NVDA?', about: 'NVDA' } });
  });
});

describe('when the stories are not there to count', () => {
  it('says a failed read failed, offers Try again, and shows no old count', async () => {
    held.client = { from: () => { throw new Error('down'); } };
    await page();
    const loud = card('How loud is it?');
    expect(loud.textContent).toContain('Stories could not be read');
    expect(within(loud).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(within(loud).queryByRole('img')).toBeNull();
  });

  it('says a company was never read, and that Australian companies are not counted', async () => {
    held.client = fakeSupabase({ hype_scores: [], ticker_news_map: [], news_items: [] });
    await page();
    expect(card('How loud is it?').textContent).toContain('Lyra has not read any news about NVDA yet');
    cleanup();
    await page({ symbol: 'BHP.AX' });
    expect(card('How loud is it?').textContent).toContain('Lyra does not count stories about BHP.AX');
  });

  it('says no stories were found in the days read, which is not a failure', async () => {
    held.client = fakeSupabase({ ...rowsOf([]), hype_scores: [{ ticker: 'NVDA', recent_count: 0, computed_at: READ }] });
    await page();
    expect(card('How loud is it?').textContent).toContain('No stories in these 8 days');
    expect(screen.queryByRole('region', { name: 'What are they saying?' })).toBeNull();
    expect(card('Did the price care?')).toBeTruthy();
  });

  it('gives the last day read when the read is old', async () => {
    await page({ now: new Date('2026-12-27T00:00:00Z') });
    expect(screen.getByRole('status').textContent).toContain('Stories were last read on Wed 23 Dec');
  });

  it('draws no bar for a day whose stories have been cleared, and no picture once too few are left', async () => {
    await page({ now: new Date('2026-12-28T16:00:00Z') });
    expect(within(card('How loud is it?')).getByRole('img').getAttribute('aria-label')).toBe(
      'Stories about NVDA a day: Sat 19 Dec 0, Sun 20 Dec 0, Mon 21 Dec 3, Tue 22 Dec 11, Wed 23 Dec 2 so far.',
    );
    cleanup();
    await page({ now: new Date('2027-01-03T16:00:00Z') });
    const loud = card('How loud is it?');
    expect(loud.textContent).toContain('Stories were last read on Wed 23 Dec');
    expect(loud.textContent).toContain('too few are left to count');
    expect(within(loud).queryByRole('img')).toBeNull();
    expect(card('What does it mean for me?')).toBeTruthy();
  });

  it('keeps the stories when the prices or the links did not come back, and says which is missing', async () => {
    held.doing.mockResolvedValue(null);
    const rows = fakeSupabase(rowsOf(WEEK));
    held.client = { from: (table: string) => { if (table === 'news_items') throw new Error('down'); return rows.from(table); } };
    await page();
    expect(card('Did the price care?').textContent).toContain('could not be read just now');
    const stories = card('What are they saying?');
    expect(stories.textContent).toContain('Ward 2026-12-23 item 1');
    expect(stories.textContent).toContain('The links did not load');
  });
});

describe('with a count saved for every day', () => {
  /** `days` saved days to Tue 22 Dec: `usual` stories on a trading day and none on another, but for those named. */
  const saved = (symbol: string, days: number, usual: number, named: Record<string, number> = {}) =>
    Array.from({ length: days }, (_, at) => nextDay('2026-12-22', -at)).map((day) => ({ symbol, day, stories: named[day] ?? (isQuiet(day) ? 0 : usual), outlets: 1, rule: 1 }));
  const keep = (...rows: ReturnType<typeof saved>[]) => { held.saved = fakeSupabase({ company_story_days: rows.flat() }); };
  const EARLIER = { '2026-05-06': 30, '2026-08-04': 20, '2026-08-05': 14 };
  const CALM: typeof WEEK = [['2026-12-16', { Ward: 3 }], ['2026-12-17', { Ward: 4 }], ['2026-12-18', { Lantern: 2 }], ['2026-12-21', { Beacon: 3 }], ['2026-12-22', { Lantern: 4 }], ['2026-12-23', { Ward: 1 }]];
  const long = Array.from({ length: 420 }, (_, at) => nextDay('2026-12-22', at - 419)).filter((day) => !isQuiet(day));
  const closes = (at: (day: string) => number) => ({ dates: long, closes: long.map(at), lastDayFinished: true });
  const GROUP = { name: 'Semiconductors', symbols: ['NVDA', 'AMD', 'MU'] };
  const shares = { pct: 6.2, of: null };

  beforeEach(() => {
    held.doing.mockResolvedValue({ own: closes((day) => (day >= '2026-12-17' ? 91 : day >= '2026-08-04' && day < '2026-10-01' ? 90 : 100)), indexName: 'S&P 500', market: closes(() => 50), views: [] });
  });

  it('answers with the last full day against its usual, and shows an unusual day, a usual one and the usual itself apart', async () => {
    keep(saved('NVDA', 440, 3));
    await page();
    const loud = card('How loud is it?');
    expect(loud.textContent).toContain('11 stories on Tue 22 Dec, over 3 times its usual');
    expect(within(loud).getByRole('img').getAttribute('aria-label')).toMatch(/^Stories about NVDA a day, usually 3: Tue 24 Nov 3, .*Thu 17 Dec 20, .*Wed 23 Dec 2 so far\.$/);
    expect([...within(loud).getByRole('list', { name: 'What the bars mean' }).children].map((key) => key.textContent)).toEqual(['Unusual day', 'Usual day', 'So far that day', 'Its usual, 3']);
    expect(loud.textContent).not.toContain('no usual day');
    // Thirty bars are too narrow to press: the days whose stories are kept have a row of their own.
    const picks = within(within(loud).getByRole('list', { name: 'Pick a day' })).getAllByRole('link');
    expect(picks.map((pick) => pick.getAttribute('aria-label'))).toEqual(['Wed 16 Dec: 1 story', 'Thu 17 Dec: 20 stories', 'Fri 18 Dec: 4 stories', 'Mon 21 Dec: 3 stories', 'Tue 22 Dec: 11 stories', 'Wed 23 Dec: 2 stories so far']);
    expect(loud.textContent).toContain('Stories are kept for 10 days, so an older day does not open.');
  });

  it('draws a day that was not read as a band, says so, and never as a quiet day', async () => {
    keep(saved('NVDA', 440, 3).filter(({ day }) => day !== '2026-12-02'));
    await page();
    const loud = card('How loud is it?');
    expect(within(loud).getByRole('img').getAttribute('aria-label')).toContain('Wed 2 Dec not read');
    expect(within(loud).getByRole('list', { name: 'What the bars mean' }).textContent).toContain('Not read');
    expect(loud.querySelectorAll('[data-tone="unread"]')).toHaveLength(1);
  });

  it('measures the price from the day before the rise began, and shades its unusual days', async () => {
    keep(saved('NVDA', 440, 3));
    await page();
    const price = card('Did the price care?');
    expect(price.textContent).toContain('Down 9.0% since the day before its first unusual day');
    expect([...price.querySelectorAll('[data-unusual-day]')].map((band) => band.getAttribute('data-unusual-day'))).toEqual(['2026-12-17', '2026-12-22']);
    expect(price.textContent).toContain('That does not show one caused the other.');
    // The shade has a mark of its own: on the bars above, the half-strength dot is a usual day.
    const mark = (list: string, says: string) => within(screen.getByRole('list', { name: list })).getByText(says).parentElement!.querySelector('[aria-hidden]')!.className;
    expect(mark('What is shaded', 'Unusual day')).not.toBe(mark('What the bars mean', 'Usual day'));
    expect(mark('What is shaded', 'Unusual day')).not.toContain('rounded-full');
  });

  it('sets the company beside its group, each against its own usual', async () => {
    keep(saved('NVDA', 440, 3), saved('AMD', 100, 4), saved('MU', 100, 2));
    await page({ group: GROUP });
    const beside = card('This company, or everyone?');
    expect(beside.textContent).toContain('This company. Its peers are near their usual');
    expect(within(beside).getAllByRole('listitem').map((tile) => tile.textContent)).toEqual(['NVDA39, usually 15', 'AMD20, as usual', 'MU10, as usual']);
    expect(beside.textContent).toContain('The 2 peers are those in Semiconductors with the most stories in a usual week.');
    cleanup();
    await page();
    expect(card('This company, or everyone?').textContent).toContain('Lyra has no group for NVDA.');
  });

  it('shows every earlier rise, up or down, and what each would be on the share held, as sums and not a forecast', async () => {
    keep(saved('NVDA', 440, 3, EARLIER));
    await page({ mine: shares });
    const before = card('Has this happened before?');
    expect(before.textContent).toContain('Twice in the past year: one fell, one did not move');
    expect(within(before).getByRole('img').getAttribute('aria-label')).toBe('NVDA over the 20 trading days after each rise in its stories, from the close before: May +0.0%, Aug -10.0%, now -9.0% at day 4.');
    expect(before.textContent).toContain('Two are too few to say what comes next.');
    const me = card('What does it mean for me?');
    expect(me.textContent).toContain('Your portfolio, if it repeats');
    expect(me.textContent).toContain('Aug, -10.0%-0.6%');
    expect(me.textContent).toContain('It is not a forecast.');
    cleanup();
    // Not held: there is no share to work it out on.
    await page({ mine: 'none' });
    expect(card('What does it mean for me?').textContent).not.toContain('if it repeats');
  });

  it('says none when no earlier day was unusual, and how far back it looked when counting began later', async () => {
    keep(saved('NVDA', 440, 3));
    await page({ mine: shares });
    expect(card('Has this happened before?').textContent).toContain('No earlier day had 3 times its usual in the past year.');
    expect(card('What does it mean for me?').textContent).not.toContain('if it repeats');
    cleanup();
    keep(saved('NVDA', 120, 3));
    await page();
    expect(card('Has this happened before?').textContent).toContain('No earlier day had 3 times its usual since 25 Aug 2026, when counting began.');
  });

  it('says how long since the peak and that it is not over while the last full day is still unusual', async () => {
    keep(saved('NVDA', 440, 3, { '2026-12-10': 52 }));
    await page();
    const fading = card('Is it fading?');
    expect(fading.textContent).toContain('Yes, but not over. 12 days since the peak');
    expect(fading.textContent).toContain('Usual (mark)3');
    expect(fading.querySelector('[data-usual-mark]')).not.toBeNull();
    // The peak's stories are gone, so it has no row to open; the days still kept have.
    const spread = card('How did it spread?');
    expect(spread.textContent).not.toContain('Peak: 52');
    expect(spread.textContent).toContain('6 outlets by Wed 23 Dec, from 1 on Wed 16 Dec');
    expect(within(spread).getAllByRole('link').every((link) => /day=2026-12-(1[6-9]|2[0-3])#/.test(link.getAttribute('href')!))).toBe(true);
  });

  it('has one picture in an ordinary month, and lists a day only when it is opened', async () => {
    held.client = fakeSupabase(rowsOf(CALM));
    keep(saved('NVDA', 440, 3));
    await page({ mine: shares, group: GROUP });
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label') ?? region.querySelector('h2')?.textContent)).toEqual(['How loud is it?']);
    expect(card('How loud is it?').textContent).toContain('4 stories on Tue 22 Dec, near its usual');
    expect(card('How loud is it?').textContent).toContain('The other pictures appear when a day has 3 times its usual, and at least 5 stories.');
    cleanup();
    await page({ pick: { day: '2026-12-17' } });
    expect(card('What are they saying?').textContent).toContain('Thu 17 Dec: 4 stories, newest first');
    expect(screen.getByRole('link', { name: 'Close these stories' }).getAttribute('href')).toBe('/tickers/NVDA/news');
    cleanup();
    // An old address asks for a day that is gone: that is no pick.
    await page({ pick: { day: '2026-11-02' } });
    expect(screen.queryByRole('region', { name: 'What are they saying?' })).toBeNull();
  });

  it('grows the chart as days are saved, and says how far along the counting is', async () => {
    keep(saved('NVDA', 20, 3));
    await page({ group: GROUP });
    const loud = card('How loud is it?');
    expect(loud.textContent).toContain('20 stories on Thu 17 Dec, the most of these 21 days');
    expect(loud.textContent).toContain('A usual shows from day 84 of counting, and this is day 20.');
    for (const name of ['This company, or everyone?', 'Has this happened before?']) {
      expect(card(name).textContent).toContain('Not enough history yetA usual shows from day 84 of counting, and this is day 20.');
      expect(within(card(name)).queryByRole('img')).toBeNull();
    }
  });

  it('says counting has not started while nothing is saved, and has a usual on day 84 and not the day before', async () => {
    await page();
    expect(card('How loud is it?').textContent).toContain('A usual shows from day 84 of counting, which has not started.');
    cleanup();
    keep(saved('NVDA', 83, 3));
    await page();
    expect(card('How loud is it?').textContent).toContain('and this is day 83.');
    cleanup();
    keep(saved('NVDA', 84, 3));
    await page();
    expect(card('How loud is it?').textContent).toContain('11 stories on Tue 22 Dec, over 3 times its usual');
    expect(card('How loud is it?').textContent).not.toContain('of counting');
  });

  it('says a failed read of the counts is that, and keeps the pictures the stories alone can draw', async () => {
    held.saved = { from: () => { throw new Error('down'); } };
    await page();
    expect(card('How loud is it?').textContent).toContain('The saved daily counts for NVDA could not be read just now.');
    expect(card('Has this happened before?').textContent).toContain('Could not be read');
    expect(document.body.textContent).not.toContain('Not enough history yet');
    expect(card('Did the price care?').textContent).toContain('NVDA -9.0% to Tue 22 Dec');
    expect(card('Is it fading?').textContent).toContain('A little. 11 stories on Tue 22 Dec, from 20');
  });

  it('never says good, bad, positive or negative with a year of counts either, or that the stories moved the price', async () => {
    keep(saved('NVDA', 440, 3, EARLIER), saved('AMD', 100, 4));
    const { container } = await page({ mine: shares, group: GROUP });
    expect(container.textContent).not.toMatch(/\b(positive|negative|bad press|sentiment|because of|led to|drove)\b/i);
  });
});
