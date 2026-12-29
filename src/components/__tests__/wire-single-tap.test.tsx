// @vitest-environment jsdom
/** The wire's rows are one tap each: a signal change opens its view, a headline opens its source, nothing nests a link. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveWire } from '@/components/LiveWire';
import type { FeedItem } from '@/lib/feed';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const signal: FeedItem = { id: 's', kind: 'signal', tone: 'pos', ticker: 'NVDA', text: 'NVDA moved to Strong', time: '2026-12-11T09:05:00Z', source: 'Signal engine', change: 6, status: 'improving' };
const sameDay: FeedItem = { id: 'n1', kind: 'news', tone: 'pos', ticker: 'NVDA', text: 'Nvidia supplier lifts output', time: '2026-12-11T03:00:00Z', source: 'Reuters', url: 'https://example.com/a', readAt: '2026-12-11T04:00:00Z' };
const otherDay: FeedItem = { id: 'n2', kind: 'news', tone: 'neutral', ticker: 'NVDA', text: 'An older story', time: '2026-12-09T03:00:00Z', source: 'Reuters', url: 'https://example.com/b' };
const noLink: FeedItem = { id: 'n3', kind: 'news', tone: 'neutral', ticker: 'AMD', text: 'Chip export rules widened', time: '2026-12-10T03:00:00Z', source: 'Wire' };

describe('the wire rows', () => {
  it('open a headline at its source as the whole row, and leave a row with no address plain', () => {
    render(<LiveWire items={[sameDay, noLink]} />);
    const link = screen.getByRole('link', { name: /Nvidia supplier lifts output/ });
    expect(link.getAttribute('href')).toBe('https://example.com/a');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.querySelector('a')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Newest first' })).getAllByRole('link')).toHaveLength(1);
    expect(screen.getByText(/no link stored/)).toBeTruthy();
  });

  it('open a signal change in a view with what was recorded, the same-day headlines only, and the way to the ticker', () => {
    render(<LiveWire items={[signal, sameDay, otherDay]} />);
    fireEvent.click(screen.getByRole('button', { name: /NVDA Moved to Strong/ }));
    // By its words: jsdom cannot work out roles inside the open view.
    const view = within(document.querySelector<HTMLElement>('[role="dialog"]')!);
    expect(view.getByText('Improving')).toBeTruthy();
    expect(view.getByText('+6')).toBeTruthy();
    expect(view.getByText('Nvidia supplier lifts output')).toBeTruthy();
    expect(view.queryByText('An older story')).toBeNull();
    expect(view.getByText('Open NVDA').closest('a')?.getAttribute('href')).toBe('/tickers/NVDA');
    expect(view.queryByText(/up from \d+/)).toBeNull();
  });

  it('keeps Back in the opened column when a 1280px WebKit sheet would change scrollbar width', () => {
    const query = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal('matchMedia', () => query);
    vi.stubGlobal('innerWidth', 1280);
    render(<LiveWire items={[signal]} />);
    fireEvent.click(screen.getByRole('button', { name: /NVDA Moved to Strong/ }));
    const opened = screen.getByRole('region', { name: 'NVDA opened' });
    expect(within(opened).getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'NVDA' })).toBeNull();
    fireEvent.click(within(opened).getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('region', { name: 'NVDA opened' })).toBeNull();
  });
});
