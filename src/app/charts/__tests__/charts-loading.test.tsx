// @vitest-environment jsdom
/**
 * Charts while it loads, as explore-charts-v3.html draws it: the page's name from the first moment, over grey
 * outlines of the leading chart and the tiles, with the one status line a screen reader hears.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ChartsLoading from '@/app/charts/loading';

afterEach(cleanup);

describe('Charts while it loads', () => {
  it('names the page and says it is loading, once', () => {
    render(<ChartsLoading />);
    expect(screen.getByRole('heading', { name: 'Charts' })).toBeTruthy();
    expect(screen.getByText('Any series Lyra holds, drawn')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('Loading the page').getAttribute('role')).toBe('status');
    expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  });

  it('draws four tile outlines, hidden from a screen reader, and no figure', () => {
    const { container } = render(<ChartsLoading />);
    const outlines = [...container.querySelectorAll('[data-skeleton]')];
    expect(outlines).toHaveLength(4);
    for (const outline of outlines) expect(outline.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/\$\s?\d|[+-]\d+(\.\d+)?%/);
  });
});
