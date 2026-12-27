// @vitest-environment jsdom
/**
 * Australian Economy while it loads, as explore-economy-v3.html frame 4 draws it: the page's name from the first
 * moment, over grey outlines of the lead card and the first tiles, with the one status line a screen reader hears.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import EconomyLoading from '@/app/economy/(list)/loading';

afterEach(cleanup);

describe('Australian Economy while it loads', () => {
  it('names the page and says it is loading, once', () => {
    render(<EconomyLoading />);
    expect(screen.getByRole('heading', { name: 'Australian Economy' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('Loading the page').getAttribute('role')).toBe('status');
    expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  });

  it('outlines the chart and four tiles, hidden from a screen reader, and shows no figure', () => {
    const { container } = render(<EconomyLoading />);
    const outlines = [...container.querySelectorAll('[data-skeleton]')];
    expect(outlines).toHaveLength(5);
    for (const outline of outlines) expect(outline.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/\d(\.\d+)?%/);
  });
});
