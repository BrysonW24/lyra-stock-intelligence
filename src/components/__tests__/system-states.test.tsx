// @vitest-environment jsdom
/**
 * The system states as system-states-v3.html draws them: one plain line, one button, at most one quiet
 * link, nothing red, nothing that moves, and no builder words ("render", "at the root", "surfaces").
 */
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/nope' }));
vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: () => [] }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
/** Set to make the bar's search throw as it draws. */
const search = vi.hoisted(() => ({ broken: false }));
vi.mock('@/components/TickerQuickSearch', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/TickerQuickSearch')>();
  return { TickerQuickSearch: (props: { daily?: boolean }) => { if (search.broken) throw new Error('the search broke'); return <real.TickerQuickSearch {...props} />; } };
});

import NotFound from '@/app/not-found';
import ErrorBoundary from '@/app/error';
import GlobalError from '@/app/global-error';
import { OfflineBanner } from '@/components/OfflineBanner';
import { LoadingWatchdog, LOADING_PATIENCE_MS } from '@/components/LoadingWatchdog';

afterEach(() => {
  search.broken = false;
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const BUILDER_WORDS = /render|at the root|surfaces|stale|Something broke/i;

describe('page not found', () => {
  it('says one line, offers Home as the button and Signal Radar as a quiet link, and keeps the search', () => {
    render(<NotFound />);
    expect(screen.getByRole('heading', { name: 'That page does not exist' })).toBeTruthy();
    expect(screen.getByText('The link may be old.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('/');
    // The scan by the name its tab and heading use (ruled 21 Dec).
    expect(screen.getByRole('link', { name: "Open Today's scan" }).getAttribute('href')).toBe('/radar');
    expect(screen.getByLabelText('Search a ticker')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(BUILDER_WORDS);
  });
});

describe('a page that hit a problem', () => {
  it('offers Try again, which re-renders, and Home as a quiet link, with the reference when there is one', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reset = vi.fn();
    const error = Object.assign(new Error('boom'), { digest: '4f2a91' });
    render(<ErrorBoundary error={error} reset={reset} />);
    expect(screen.getByRole('heading', { name: 'This page hit a problem' })).toBeTruthy();
    expect(screen.getByText('The rest of Lyra is working.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('Reference 4f2a91')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(BUILDER_WORDS);
  });

  it('has the app\'s bar: Home, the ticker search and the account', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ErrorBoundary error={new Error('boom')} reset={() => {}} />);
    const bar = within(screen.getByRole('banner'));
    expect(bar.getByRole('link', { name: 'Lyra home' }).getAttribute('href')).toBe('/');
    expect(bar.getByLabelText('Search a ticker')).toBeTruthy();
    expect(bar.getByRole('link', { name: 'Your account' }).getAttribute('href')).toBe('/account');
  });

  it('still says what happened when the search in its bar breaks too', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    search.broken = true;
    const reset = vi.fn();
    render(<ErrorBoundary error={new Error('boom')} reset={reset} />);
    expect(within(screen.getByRole('banner')).getByText('Lyra')).toBeTruthy();
    expect(screen.queryByLabelText('Search a ticker')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('prints no reference when the error has none', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ErrorBoundary error={new Error('boom')} reset={() => {}} />);
    expect(screen.queryByText(/Reference/)).toBeNull();
  });

  it('after a deploy removed the page files, keeps the title and gives the short hint and Reload', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = Object.assign(new Error('Loading chunk 123 failed.'), { name: 'ChunkLoadError' });
    render(<ErrorBoundary error={error} reset={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Lyra could not load part of this page' })).toBeTruthy();
    expect(screen.getByText('Lyra may have just been updated.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });
});

describe('the whole app failing', () => {
  it('says Lyra could not start, offers Reload Lyra, and uses no builder words', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = Object.assign(new Error('boom'), { digest: '9c07d2' });
    render(<GlobalError error={error} reset={() => {}} />, { container: document.documentElement });
    expect(screen.getByRole('heading', { name: 'Lyra could not start' })).toBeTruthy();
    expect(screen.getByText('Reloading usually fixes it.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload Lyra' })).toBeTruthy();
    expect(screen.getByText('Reference 9c07d2')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(BUILDER_WORDS);
  });
});

describe('offline', () => {
  it('says so in two short lines and offers Try again; it clears by itself when back online', () => {
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    render(<OfflineBanner />);
    expect(screen.getByText('You are offline.')).toBeTruthy();
    expect(screen.getByText('Prices and scores will not update until you are back.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    // The kit's amber notice, and Try again under it as a quiet button the width of the notice.
    expect(screen.getByRole('status').className).toContain('bg-accent-tint');
    expect(screen.getByRole('button', { name: 'Try again' }).className).toContain('w-full');
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(screen.queryByText('You are offline.')).toBeNull();
  });
});

describe('the installed app opened with no connection', () => {
  it('says Lyra is offline and Try again goes back to the live site, with nothing to fetch', () => {
    const page = new DOMParser().parseFromString(readFileSync('native/shell/index.html', 'utf8'), 'text/html');
    expect(page.querySelector('h1')?.textContent).toBe('Lyra is offline');
    expect(page.querySelector('.card p')?.textContent).toBe('Lyra needs a connection to load.');
    const button = page.querySelector('button')!;
    expect(button.textContent?.trim()).toBe('Try again');
    expect(button.getAttribute('onclick')).toBe("location.assign('https://lyra.vivacityai.com.au')");
    // It opens with no network, so a picture, font or style from anywhere would be a hole in the page.
    expect(page.querySelectorAll('img, link, script, [src], [href]')).toHaveLength(0);
  });
});

describe('a slow load', () => {
  it('after the wait, says it in two lines with one Reload button', () => {
    vi.useFakeTimers();
    render(<LoadingWatchdog />);
    act(() => void vi.advanceTimersByTime(LOADING_PATIENCE_MS + 1));
    expect(screen.getByText('Taking longer than usual.')).toBeTruthy();
    expect(screen.getByText('Lyra may have just been updated.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });
});
