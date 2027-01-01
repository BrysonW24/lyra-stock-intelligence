// @vitest-environment jsdom
/** "What the news was about" in each state theme-news-share-v3.html draws. Companies and counts are made up. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarketStoryCard } from '@/components/market-story/MarketStoryCard';
import { NewsShareCard } from '@/components/market-story/NewsShareCard';
import type { StoryPayload } from '@/lib/market-story/load';
import type { NewsShare, NewsShareRow } from '@/lib/market-story/news-share';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (label: string, share: number, usual: number | null, stories: number, mostlyOne: NewsShareRow['mostlyOne'] = null): NewsShareRow => ({
  theme: label.toLowerCase(), label, share, usual, stories, mostlyOne, ...(label === 'Unclassified' ? { unclassified: true as const } : {}),
});
const full: NewsShare = {
  day: '2026-12-30', stories: 50, compared: 20,
  rows: [row('AI', 34, 26, 19), row('Unclassified', 26, 32, 13), row('Chips', 22, 24, 13, { name: 'Northwind', stories: 9 })],
};
const noUsual = (news: NewsShare): NewsShare => ({ ...news, rows: news.rows.map((each) => ({ ...each, usual: null })) });
const draw = (news: NewsShare | 'unreadable', onRetry = () => {}) => {
  render(<NewsShareCard news={news} onRetry={onRetry} />);
  return screen.getByRole('region', { name: 'What the news was about' });
};

describe('the card', () => {
  it('draws each theme on one scale, with a mark at its usual share', () => {
    const card = draw(full);
    expect(card.textContent).toContain('Wed 30 Dec, to the US close');
    expect(card.querySelector('[data-news-line]')?.textContent).toBe('AI had more of the news than usual');
    const rows = within(card).getAllByRole('listitem');
    expect(rows.map((each) => within(each).getByRole('button').textContent)).toEqual(['AI: 34% of stories, usually 26%', 'Unclassified: 26% of stories, usually 32%', 'Chips: 22% of stories, usually 24%']);
    expect(rows.map((each) => each.querySelector<HTMLElement>('[data-share-bar]')!.style.width)).toEqual(['85%', '65%', '55%']);
    expect(rows.map((each) => each.querySelector<HTMLElement>('[data-usual-mark]')!.style.left)).toEqual(['65%', '80%', '60%']);
    expect(card.textContent).toContain('Counts what was written, not money or price.');
  });

  it('opens what is behind a theme, and closes it again', () => {
    const card = draw(full);
    const chips = within(card).getByRole('button', { name: /^Chips/ });
    expect(chips.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).getByText('Mostly one company: Northwind')).toBeTruthy();
    fireEvent.click(chips);
    expect(chips.getAttribute('aria-expanded')).toBe('true');
    const behind = document.getElementById(chips.getAttribute('aria-controls')!)!;
    expect([...behind.children].map((line) => line.textContent)).toEqual(['13 stories', '9 of them name Northwind, so this is mostly one company.', 'The usual share is the average of the last 20 trading days.']);
    expect(within(card).queryByText('Mostly one company: Northwind')).toBeNull();
    fireEvent.click(chips);
    expect(behind.hidden).toBe(true);
  });

  it('draws no usual share under 20 days, and says how many are kept', () => {
    const card = draw({ ...noUsual(full), compared: 12 });
    expect(card.textContent).toContain('12 of 20 trading days kept.\nThe usual share shows at 20.');
    expect(card.textContent).not.toMatch(/usually|Usual share|than usual/);
    expect(card.querySelector('[data-usual-mark]')).toBeNull();
  });

  it('does not promise a usual share for a day that closed early', () => {
    const card = draw({ ...noUsual(full), early: true, compared: 1 });
    expect(card.textContent).toContain('The market closed early this day, so there is no usual share to compare with.');
    expect(card.textContent).not.toContain('trading days kept');
  });

  it('names what was not read, and says whose shares these are', () => {
    const card = draw({ ...noUsual(full), stories: 31, part: { unread: ['Northwind', 'Harbour Foods'] } });
    expect(card.textContent).toContain('Some news was not read: Northwind and Harbour Foods.');
    expect(card.textContent).toContain('These shares are of the 31 stories that came.');
    expect(card.textContent).not.toContain('trading days kept');
  });

  it('keeps no stories apart from a read that failed, which can be tried again', () => {
    expect(draw({ day: '2026-12-30', stories: 0, compared: 20, rows: [] }).textContent).toContain('No stories were kept for this day.');
    cleanup();
    const again = vi.fn();
    const card = draw('unreadable', again);
    expect(card.textContent).toContain('The news could not be read just now.');
    fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
    expect(again).toHaveBeenCalledOnce();
  });
});

describe('on Today in the market', () => {
  const base: StoryPayload = { now: '2026-12-31T00:30:00Z', mode: 'supabase', snapshot: null, signals: [], held: [], watched: [], catalysts: [], headlines: [], official: [], crossovers: [], previousCloseAt: '2026-12-29T21:00:00.000Z' };
  const pictures = { session: null, yield10y: null, quotes: {}, lines: {} };
  const order = async (payload: StoryPayload) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(payload)));
    const { container } = render(<MarketStoryCard full />);
    await screen.findByRole('region', { name: 'What moved' });
    return ['left', 'right'].map((stack) => within(container.querySelector<HTMLElement>(`[data-stack="${stack}"]`)!).getAllByRole('region').map((card) => card.getAttribute('aria-label')));
  };

  it('sits under what moved on a phone and at the top of the second column on a laptop, one shown at a time', async () => {
    const [left, right] = await order({ ...base, pictures: { ...pictures, news: full } });
    expect(left!.slice(0, 3)).toEqual(['What moved', 'What the news was about', 'Why']);
    expect(right![0]).toBe('What the news was about');
    const [phone, laptop] = screen.getAllByRole('region', { name: 'What the news was about' }).map((card) => card.parentElement!.className);
    expect(phone).toBe('xl:hidden');
    expect(laptop).toBe('hidden xl:block');
  });

  it('is left out when no day has been counted', async () => {
    expect((await order({ ...base, pictures })).flat()).not.toContain('What the news was about');
  });
});
