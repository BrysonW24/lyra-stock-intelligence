// @vitest-environment jsdom
/**
 * From a tap to the next page: the bottom bar never leaves the screen, the tapped tab is lit at once, and a thin line
 * starts with the press. There is never a second bar, and none on the way to a page that has none.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { House, Star } from 'lucide-react';
import { useEffect, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const route = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.path, useRouter: () => ({ push: () => undefined }) }));

import { FrameBar } from '@/components/FrameBar';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { PhoneBar } from '@/components/PhoneBar';
import { pageFrom, TapLine } from '@/components/TapLine';
import { barIsUp, leaveBar, type PhoneBarContents } from '@/components/between-pages';

const BAR: PhoneBarContents = {
  items: [{ href: '/', short: 'Home', icon: House }, { href: '/watchlist', short: 'Watchlist', icon: Star }],
  exploreName: 'Explore',
  explorePages: ['/themes', '/economy'],
  daily: true,
};
/** A page as the shell draws it: its own bar, and what that bar holds left for the wait after it. */
function Page() {
  useLayoutEffect(() => barIsUp(), []);
  useEffect(() => leaveBar(BAR));
  return <PhoneBar bar={BAR} pathname={route.path} onExplore={() => undefined} />;
}
const App = ({ loading, broken = false }: { loading: boolean; broken?: boolean }) => (
  <>
    {broken ? <p>This page could not open</p> : loading ? <LoadingWatchdog /> : <Page />}
    <FrameBar />
  </>
);

beforeEach(() => {
  route.path = '/';
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the bottom bar between two pages', () => {
  it('stays while the next page loads, with the tapped tab lit and every tab still a link', () => {
    const { rerender } = render(<App loading={false} />);
    expect(screen.getAllByRole('navigation', { name: 'Primary' })).toHaveLength(1);
    route.path = '/watchlist';
    rerender(<App loading />);
    expect(screen.getAllByRole('navigation', { name: 'Primary' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Watchlist' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    // There is no page yet to open Explore over.
    expect((screen.getByRole('button', { name: 'Explore' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<App loading={false} />);
    expect(screen.getAllByRole('navigation', { name: 'Primary' })).toHaveLength(1);
    expect((screen.getByRole('button', { name: 'Explore' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('is the same bar in the same place, item for item', () => {
    const { container, rerender } = render(<App loading={false} />);
    const before = container.querySelector('nav')!.outerHTML;
    rerender(<App loading />);
    expect(container.querySelector('nav')!.outerHTML).toBe(before.replace('data-count="explore-open"', 'data-count="explore-open" disabled=""'));
  });

  it('lights Explore on the way to one of its pages', () => {
    const { rerender } = render(<App loading={false} />);
    route.path = '/themes/power-grid';
    rerender(<App loading />);
    expect(screen.getByRole('button', { name: 'Explore' }).className).toContain('text-blue-info');
  });

  it('stays when a slow page offers a reload', () => {
    vi.useFakeTimers();
    const { rerender } = render(<App loading={false} />);
    rerender(<App loading />);
    act(() => void vi.advanceTimersByTime(8_100));
    expect(screen.getByRole('button', { name: 'Reload' })).not.toBeNull();
    expect(screen.getAllByRole('navigation', { name: 'Primary' })).toHaveLength(1);
  });

  it('goes when the wait ends in a page with no bar of its own, where Explore could never open', () => {
    const { rerender } = render(<App loading={false} />);
    rerender(<App loading />);
    rerender(<App loading={false} broken />);
    expect(screen.queryByRole('navigation', { name: 'Primary' })).toBeNull();
  });

  it('is not drawn on the way to a page that has none', () => {
    const { rerender } = render(<App loading={false} />);
    for (const path of ['/auth/login', '/privacy', '/welcome', '/transparency/rules']) {
      route.path = path;
      rerender(<App loading />);
      expect(screen.queryByRole('navigation', { name: 'Primary' })).toBeNull();
    }
  });
});

describe('the line that starts with a press', () => {
  const press = (href: string, more: Record<string, unknown> = {}, attributes: Record<string, string> = {}) => {
    const link = document.createElement('a');
    link.setAttribute('href', href);
    for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value);
    // As next/link does: the browser itself goes nowhere.
    link.addEventListener('click', (event) => event.preventDefault());
    link.append(document.createElement('span'));
    document.body.append(link);
    fireEvent.click(link.firstElementChild!, more);
    link.remove();
  };
  const line = () => screen.queryByTestId('tap-line');

  it('is up as soon as the link is pressed, and gone once the address is the new page\'s', () => {
    vi.useFakeTimers();
    render(<TapLine />);
    expect(line()).toBeNull();
    press('/tickers/NVDA');
    expect(line()).not.toBeNull();
    act(() => void vi.advanceTimersByTime(1_000));
    expect(line()).not.toBeNull();
    window.history.pushState(null, '', '/tickers/NVDA');
    act(() => void vi.advanceTimersByTime(60));
    expect(line()).toBeNull();
  });

  it('does not stay for a page that never comes', () => {
    vi.useFakeTimers();
    render(<TapLine />);
    press('/tickers/NVDA');
    act(() => void vi.advanceTimersByTime(10_100));
    expect(line()).toBeNull();
  });

  it('is not drawn for a press that leaves this page where it is', () => {
    render(<TapLine />);
    press('/');
    press('/#main');
    press('https://example.com/news');
    press('/portfolio', { metaKey: true });
    press('/portfolio', { button: 1 });
    press('/portfolio', {}, { target: '_blank' });
    press('/export.csv', {}, { download: '' });
    expect(line()).toBeNull();
  });

  it('knows a tab kept in the address as another page', () => {
    const link = document.createElement('a');
    link.setAttribute('href', '/radar?view=falls');
    const event = { target: link, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
    expect(pageFrom(event, 'http://localhost:3000/radar')).toBe('http://localhost:3000/radar?view=falls');
    expect(pageFrom(event, 'http://localhost:3000/radar?view=falls')).toBeNull();
  });
});
