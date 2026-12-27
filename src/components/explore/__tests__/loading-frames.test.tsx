// @vitest-environment jsdom
/** The Explore pages while they are fetched, as their version 3 drawings have it: the page's own name over grey outlines in its shape. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/' }));

import CalendarLoading from '@/app/calendar/loading';
import RisingNamesLoading from '@/app/emerging-winners/(list)/loading';
import FindingsLoading from '@/app/findings/loading';
import NewsLoading from '@/app/intelligence/loading';
import StoryLoading from '@/app/intelligence/[story]/loading';
import InvestorsLoading from '@/app/investors/loading';
import NewListingsLoading from '@/app/ipos/(list)/loading';
import AppLoading from '@/app/loading';
import RadarLoading from '@/app/radar/loading';
import SmallCompaniesLoading from '@/app/small-caps/(list)/loading';
import SmartMoneyLoading from '@/app/smart-money/loading';
import ThemesLoading from '@/app/themes/(list)/loading';
import WireLoading from '@/app/wire/loading';
import { LOADING_PATIENCE_MS } from '@/components/LoadingWatchdog';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The outlines from top to bottom: what each is, and the height of every block in it. */
const outlines = (root: Element) =>
  [...root.querySelectorAll('main [data-outline], main .space-y-\\[12px\\] > [data-skeleton]')].map((el) => {
    const blocks = el.matches('[data-skeleton]') ? [el] : [...el.querySelectorAll('[data-skeleton]')];
    return `${el.getAttribute('data-outline') ?? 'bar'} ${blocks.map((block) => parseInt((block as HTMLElement).style.height, 10)).join(' ')}`;
  });

const PAGES = [
  ["Today's scan", '', RadarLoading, ['card 14 38 8 14', 'chips 44 44 44', 'card 20 52 52 52 52']],
  ['What Lyra found', 'Setups written up, with their evidence', FindingsLoading, ['chips 44 44 44', 'card 20 52 52 52 52']],
  ['Smart Money', 'Government and big-tech money into small companies', SmartMoneyLoading, ['card 14 38 20 14', 'chips 44 44 44', 'card 20 52 52 52 52']],
  ['Well-known investors', 'What managers last disclosed', InvestorsLoading, ['card 20 14', 'bar 52', 'card 20 52 52 52 52 52']],
  ['News that matters', 'On the names Lyra scans', NewsLoading, ['bar 44', 'card 20 44 8 44 8 44 8', 'card 20 44 8']],
  ['Calendar', 'What is coming, by date', CalendarLoading, ['chips 44 44 44 44', 'card 64', 'card 20 52 52', 'card 20 52']],
  ['Latest news', 'Newest first', WireLoading, ['card 16 40 8 20', 'bar 52', 'bar 44', 'card 20 44 20 44 20 44 20']],
  ['Themes', '', ThemesLoading, ['card 14 38 8', 'chips 44 44 44', 'card 20 152 152 152 152 152 152']],
  ['Rising names', 'Small companies that resemble past winners', RisingNamesLoading, ['card 14 38 8 14', 'card 20 14 104 104 104 104', 'chips 44 44 44', 'card 20 52 52 52 52']],
  ['Small companies', '', SmallCompaniesLoading, ['card 14 38 20 160', 'card 20 44 52 52 52']],
  ['New listings', 'Recent and coming listings', NewListingsLoading, ['bar 52', 'card 14 38 20 14', 'card 20 108 108 108 108']],
] as const;

describe.each(PAGES)('%s on its way', (title, sub, Loading, shape) => {
  it('has its own name, a way back, and grey outlines in the shape drawn', () => {
    const { container } = render(<Loading />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(outlines(container)).toEqual(shape);
  });

  it('says it is loading, and says nothing that only the read can know', () => {
    render(<Loading />);
    const main = screen.getByRole('main');
    expect(main.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Loading the page').getAttribute('role')).toBe('status');
    expect(main.textContent).toBe(`${title}${sub}Loading the page`);
  });
});

it('keeps an opened story on the app\'s own loading page, not under the name of the news', () => {
  expect(StoryLoading).toBe(AppLoading);
});

it('offers a reload when the wait runs long, as every loading screen does', () => {
  vi.useFakeTimers();
  render(<RadarLoading />);
  expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
  act(() => void vi.advanceTimersByTime(LOADING_PATIENCE_MS));
  expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
});
