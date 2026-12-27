// @vitest-environment jsdom
/**
 * Walk of live 0.545.0 (20 Dec): an opened signal change on /wire was titled "score rose to 100 since the previous
 * trading day - a strong setup (+27)": no ticker, lower case. The engine's text carries neither. The row stands under its
 * ticker and starts with a capital, and the opened view is titled with the ticker (explore-wire-v3.html).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LiveWire } from '@/components/LiveWire';
import type { FeedItem } from '@/lib/feed';

afterEach(cleanup);

const signal = (ticker: string, text: string): FeedItem => ({
  id: `s-${ticker}`, kind: 'signal', tone: 'pos', ticker, text, time: '2026-12-20T10:00:00Z', source: 'Signal engine', change: 27, status: 'improving',
});

/** The opened view's title, and the name a screen reader gives the view. */
function openedTitle(): string[] {
  const dialog = document.querySelector('[role="dialog"]')!;
  return [dialog.querySelector('h2')!.textContent!, dialog.getAttribute('aria-label')!];
}

describe('an opened signal change on the wire', () => {
  it('is titled with its ticker, and its row reads as a sentence under it', () => {
    render(<LiveWire items={[signal('CTSH', 'score rose to 100 since the previous trading day - a strong setup (+27)')]} />);
    fireEvent.click(screen.getByRole('button', { name: /^CTSH Score rose to 100 since the previous trading day - a strong setup \(\+27\)/ }));
    expect(openedTitle()).toEqual(['CTSH', 'CTSH']);
  });

  it('does not say the ticker twice when the text already starts with it', () => {
    render(<LiveWire items={[signal('NVDA', 'NVDA moved to Strong')]} />);
    fireEvent.click(screen.getByRole('button', { name: /^NVDA Moved to Strong/ }));
    expect(openedTitle()).toEqual(['NVDA', 'NVDA']);
  });
});
