// @vitest-environment jsdom
/**
 * Commodities while it loads, as explore-commodities-v3.html draws it: the page's name from the first moment, over
 * grey outlines of the tiles and the rows, with the one status line a screen reader hears.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import CommoditiesLoading from '@/app/commodities/(list)/loading';
import { COMMODITIES } from '@/lib/commodities';

afterEach(cleanup);

describe('Commodities while it loads', () => {
  it('is the list\'s alone: a loading frame beside [slug] would open copper under the list\'s name', () => {
    expect(existsSync(join(process.cwd(), 'src/app/commodities/loading.tsx'))).toBe(false);
  });

  it('names the page and says it is loading, once', () => {
    render(<CommoditiesLoading />);
    expect(screen.getByRole('heading', { name: 'Commodities' })).toBeTruthy();
    expect(screen.getByText('The raw materials behind the build-out')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('Loading the page').getAttribute('role')).toBe('status');
    expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  });

  it('draws two tile outlines and four row outlines, hidden from a screen reader, and no figure', () => {
    const { container } = render(<CommoditiesLoading />);
    const outlines = [...container.querySelectorAll('[data-skeleton]')];
    expect(outlines).toHaveLength(2);
    for (const outline of outlines) expect(outline.closest('[aria-hidden="true"]')).not.toBeNull();
    // The board above them keeps a row for each material, so the page does not jump when it lands.
    expect(container.querySelectorAll('[data-board-outline][aria-hidden="true"] .terminal-panel > span')).toHaveLength(COMMODITIES.length);
    expect(container.textContent).not.toMatch(/\$\s?\d|[+-]\d+(\.\d+)?%/);
  });
});
