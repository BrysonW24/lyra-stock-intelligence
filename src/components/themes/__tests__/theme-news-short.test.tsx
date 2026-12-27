// @vitest-environment jsdom
// The theme list shows three news rows, the rest of those given behind Show more (walk, 21 Dec: eight).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ThemeRadar } from '@/components/themes/ThemeRadar';
import { getCapitalEvents, getThemes } from '@/lib/world-radar';

afterEach(cleanup);

describe('newest capital news', () => {
  it('shows three, then the rest on Show more, never calling them all the news', () => {
    const newest = getCapitalEvents().slice(0, 8);
    const view = render(<ThemeRadar themes={getThemes()} newest={newest} />);
    const rows = () => view.container.querySelectorAll('time').length;
    expect(rows()).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: `Show ${newest.length - 3} more` }));
    expect(rows()).toBe(newest.length);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(rows()).toBe(3);
  });

  it('draws a dot for each row shown on a line from the oldest of them to the newest, and none for one day', () => {
    const [event] = getCapitalEvents();
    const on = (...dates: string[]) => dates.map((date, at) => ({ ...event!, id: String(at), date }));
    const view = render(<ThemeRadar themes={getThemes()} newest={on('2026-06-11', '2026-06-06', '2026-06-01', '2026-04-22')} />);
    const dots = () => [...view.container.querySelectorAll<HTMLElement>('[data-date-dot]')].map((dot) => [dot.dataset.dateDot, dot.style.left]);
    expect(screen.getByRole('img', { name: '3 pieces of capital news, from 1 Jun to 11 Jun' })).toBeTruthy();
    expect(dots()).toEqual([['11 Jun', '100.0%'], ['6 Jun', '50.0%'], ['1 Jun', '0.0%']]);
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }));
    expect(dots()).toHaveLength(4);
    expect(screen.getByRole('img', { name: '4 pieces of capital news, from 22 Apr to 11 Jun' })).toBeTruthy();
    cleanup();
    const one = render(<ThemeRadar themes={getThemes()} newest={on('2026-06-11', '2026-06-11')} />);
    expect(one.container.querySelector('[data-date-dot]')).toBeNull();
  });
});
