// @vitest-environment jsdom
/**
 * Three pages answer "what happened": Updates, Today in the market and the Full read (v4-16). Each says in one
 * line what it is, the three lines differ, and no page is a dead end: Updates leads to both others, and the
 * other two close with a card that leads back.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const copy = vi.hoisted(() => ({ mode: 'demo' }));

vi.mock('next/navigation', () => ({ usePathname: () => '/story', useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/data', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data')>()),
  getDashboardData: async () => ({ mode: copy.mode }),
}));
vi.mock('@/components/market-story/MarketStoryCard', () => ({ MarketStoryCard: () => <section aria-label="What moved" /> }));

import FullReadPage from '@/app/updates/read/page';
import { PageHeader } from '@/components/ScreenKitForms';
import { DAY_READS, OtherReads, ReadSub, type DayRead } from '@/components/updates/DayReads';
import { MarketReadView } from '@/components/updates/MarketReadView';
import type { SessionView } from '@/lib/updates/session-view';
import type { PublishedRead } from '@/lib/updates/store';

afterEach(() => {
  cleanup();
  copy.mode = 'demo';
});

const read: PublishedRead = { kind: 'market_read', session: '2026-12-11', factsHash: 'abc', publishedAt: '2026-12-11T22:00:00.000Z', figures: [], prose: null, proseNote: null, writer: null };
const view: SessionView = { names: 3, up: 2, down: 1, flat: 0, middle: 0.4, strong: [], left: [], rises: [], falls: [], groups: [] };
/** Friday 11 Dec 2026, after the US close, as an absolute instant. */
const close = new Date('2026-12-11T22:30:00Z');

/** What a page says it is: the line under its name and its day. */
const says = () => document.querySelector('[data-what-this-is]')?.textContent;
/** The card's rows: where each leads, its name and its line. */
const rows = () => within(screen.getByRole('region', { name: 'More on the day' })).getAllByRole('link').map((link) => [link.getAttribute('href'), link.textContent]);
const row = (page: DayRead) => [DAY_READS[page].href, `${DAY_READS[page].name}${DAY_READS[page].is}`];

/** Every element in a tree that has not been drawn, for a page whose parts wait on the network. */
function findAll(node: ReactNode, match: (element: ReactElement) => boolean, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) findAll(child as ReactNode, match, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  if (match(node)) out.push(node);
  findAll((node.props as { children?: ReactNode }).children, match, out);
  return out;
}

describe('the three reads of the day', () => {
  it('gives each page one line of its own, and each a different one', () => {
    const lines = (Object.keys(DAY_READS) as DayRead[]).map((page) => DAY_READS[page].is);
    expect(lines).toEqual(['The last US session in figures', 'What moved and why, each line with its source', 'The day in full: news, themes, big moves and what is coming up']);
    expect(new Set(lines).size).toBe(3);
    // One sentence each, and short enough to stay one line on a phone under the page's name.
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(64);
  });

  it('says on Updates what Updates is, under its day, and still leads to the full read', () => {
    render(<MarketReadView read={read} available now={close} view={view} />);
    const header = screen.getByRole('heading', { level: 1, name: 'Updates' }).parentElement!;
    expect([...header.querySelectorAll('p > span.block')].map((line) => line.textContent)).toEqual(['US session · Fri 11 Dec', 'The last US session in figures.']);
    expect(screen.getByText('Open the full read').closest('a')?.getAttribute('href')).toBe('/updates/read');
    // Updates has its own way to each of the other two, so it draws no second set of links.
    expect(screen.queryByRole('region', { name: 'More on the day' })).toBeNull();
  });

  it('still says what Updates is when there is no read to date it by', () => {
    render(<MarketReadView read={null} available now={close} />);
    const header = screen.getByRole('heading', { level: 1, name: 'Updates' }).parentElement!;
    expect([...header.querySelectorAll('p > span.block')].map((line) => line.textContent)).toEqual(['The last US session in figures.']);
  });

  it('says on Today in the market what it is, and closes with the other two', async () => {
    const { default: StoryPage } = await import('@/app/story/page');
    render(<>{await StoryPage()}</>);
    expect(screen.getByRole('heading', { level: 1, name: 'Today in the market' })).toBeTruthy();
    expect(says()).toBe('What moved and why, each line with its source.');
    expect(rows()).toEqual([row('updates'), row('full')]);
    // The card comes after the story, never before it.
    expect(screen.getByRole('region', { name: 'What moved' }).compareDocumentPosition(screen.getByRole('region', { name: 'More on the day' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves the Full read out on Solo, where Updates does not offer it either', async () => {
    copy.mode = 'solo';
    const { default: StoryPage } = await import('@/app/story/page');
    render(<>{await StoryPage()}</>);
    expect(rows()).toEqual([row('updates')]);
  });

  it('says on the Full read what it is, and closes with the other two', async () => {
    const page = (await FullReadPage()) as ReactElement;
    const [header] = findAll(page, (element) => element.type === PageHeader);
    const sub = (header!.props as { title: string; sub: ReactElement }).sub;
    expect((header!.props as { title: string }).title).toBe('Full read');
    expect(sub.type).toBe(ReadSub);
    expect((sub.props as { page: DayRead }).page).toBe('full');
    const [others] = findAll(page, (element) => element.type === OtherReads);
    render(<ul>{others}</ul>);
    expect(rows()).toEqual([row('updates'), row('story')]);
    // Last on the page, after the read itself.
    const parts = (findAll(page, (element) => (element.props as { 'data-follows-text'?: boolean })['data-follows-text'] !== undefined)[0]!.props as { children: ReactElement[] }).children;
    expect(parts.at(-1)?.type).toBe(OtherReads);
  });

  it('draws the day over the line, and the line alone with no day', () => {
    const { rerender } = render(<p><ReadSub page="full" day="Read Fri 11 Dec" /></p>);
    expect([...document.querySelectorAll('p > span.block')].map((line) => line.textContent)).toEqual(['Read Fri 11 Dec', 'The day in full: news, themes, big moves and what is coming up.']);
    rerender(<p><ReadSub page="story" /></p>);
    expect([...document.querySelectorAll('p > span.block')].map((line) => line.textContent)).toEqual(['What moved and why, each line with its source.']);
  });

  it('draws no card with nothing to lead to', () => {
    const { container } = render(<OtherReads page="updates" without={['story', 'full']} />);
    expect(container.innerHTML).toBe('');
  });
});
