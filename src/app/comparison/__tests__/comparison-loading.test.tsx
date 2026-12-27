// @vitest-environment jsdom
/**
 * Compare names while it loads, as explore-comparison-v3.html draws it: the page's name from the first moment, over
 * grey outlines of the names, the chart and the table, with the one status line a screen reader hears.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ComparisonLoading from '@/app/comparison/loading';

afterEach(cleanup);

describe('Compare names while it loads', () => {
  it('names the page and says it is loading, once', () => {
    render(<ComparisonLoading />);
    expect(screen.getByRole('heading', { name: 'Compare names' })).toBeTruthy();
    expect(screen.getByText('Up to six names, side by side')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('Loading the page').getAttribute('role')).toBe('status');
    expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  });

  it('outlines the names, the chart and the table, hidden from a screen reader, with no figure', () => {
    const { container } = render(<ComparisonLoading />);
    const outlines = [...container.querySelectorAll('[data-outline]')];
    expect(outlines.map((outline) => outline.getAttribute('data-outline'))).toEqual(['names', 'chart', 'table']);
    for (const outline of outlines) expect(outline.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/\$\s?\d|[+-]\d+(\.\d+)?%/);
  });
});
